// Army list units: composition, equipment, points, wounds, damage and healing.
(function (root) {
  'use strict';

  let counter = 0;
  const uid = () => `u${Date.now().toString(36)}${(counter++).toString(36)}`;

  const findDatasheet = (data, factionId, datasheetId) => {
    const faction = data.factions.find((f) => f.id === factionId);
    return faction && faction.units.find((u) => u.id === datasheetId);
  };

  // The words naming a model, ignoring its listed equipment ("Neophyte with Bolt Pistol" -> neophyte).
  const nameWords = (name) => name.toLowerCase().split(' with ')[0].split(/\s+/);

  // Stat line for a model type: exact name, else most shared words (fewest Wounds on a tie), else the first.
  function profileFor(sheet, modelName) {
    const exact = sheet.profiles.find((p) => p.name.toLowerCase() === modelName.toLowerCase());
    if (exact) return exact;
    const words = nameWords(modelName);
    const scored = sheet.profiles
      .map((p) => ({ p, score: nameWords(p.name).filter((w) => words.includes(w)).length }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.p.W - b.p.W);
    return scored.length ? scored[0].p : sheet.profiles[0];
  }

  // Default equipment for a given number of each model type.
  function defaultLoadout(sheet, counts) {
    const loadout = {};
    sheet.models.forEach((m) => {
      const items = {};
      for (const o of sheet.options.filter((x) => x.model === m.name)) items[o.id] = 0;
      for (const item of m.template) items[item.id] = item.count * counts[m.name];
      loadout[m.name] = items;
    });
    return loadout;
  }

  function createModels(sheet, counts) {
    const models = [];
    // Character/leader models are listed last so they are allocated damage last.
    const ordered = [...sheet.models].sort((a, b) => Number(a.leader) - Number(b.leader));
    const character = sheet.keywords.includes('Character');
    for (const m of ordered) {
      const p = profileFor(sheet, m.name);
      for (let i = 0; i < counts[m.name]; i++) {
        models.push({ name: m.name, max: p.W, w: p.W, Sv: p.Sv, invuln: p.invuln_sv, T: p.T, character });
      }
    }
    return models;
  }

  function createUnit(data, factionId, datasheetId) {
    const sheet = findDatasheet(data, factionId, datasheetId);
    const counts = {};
    for (const m of sheet.models) counts[m.name] = m.min;
    return {
      uid: uid(), faction: factionId, sheet: datasheetId, name: sheet.name,
      counts, loadout: defaultLoadout(sheet, counts), models: createModels(sheet, counts),
      leaders: [], enhancement: null, warlord: false, notes: '',
      startsInReserves: false, shocked: false, flags: {},
    };
  }

  // Change the number of one model type and rebuild equipment and wounds.
  function setModelCount(data, unit, modelName, count) {
    const sheet = findDatasheet(data, unit.faction, unit.sheet);
    const m = sheet.models.find((x) => x.name === modelName);
    unit.counts[modelName] = Math.max(m.min, Math.min(m.max, count));
    unit.loadout = defaultLoadout(sheet, unit.counts);
    unit.models = createModels(sheet, unit.counts);
  }

  // Warnings for equipment that breaks a per-unit limit or gives a model too few or too many weapons.
  function loadoutWarnings(data, unit) {
    const sheet = findDatasheet(data, unit.faction, unit.sheet);
    const total = Object.values(unit.counts).reduce((a, b) => a + b, 0);
    const warnings = [];
    for (const limit of sheet.limits) {
      // A limit names one model type, or applies to the whole unit.
      const models = sheet.models.filter((m) => !limit.model || m.name === limit.model);
      const held = (id) => models.reduce((n, m) => n + (unit.loadout[m.name][id] || 0), 0);
      // A choice can list the default weapon alongside the upgrade; only the upgrade counts.
      const stock = models.flatMap((m) => m.template.map((t) => t.id));
      const upgrades = new Map(limit.choices.flat().filter((c) => !stock.includes(c.id)).map((c) => [c.id, c.count]));
      const ids = [...upgrades.keys()];
      const used = ids.reduce((n, id) => n + Math.ceil(held(id) / upgrades.get(id)), 0);
      const tier = [...(limit.breakpoints || [])].sort((a, b) => a.models - b.models).filter((b) => total >= b.models).pop();
      const allowed = tier ? tier.choices : 0;
      if (used > allowed) warnings.push(`${limit.model || 'Unit'}: ${used} × ${ids.join(' / ')} selected, limit is ${allowed} at ${total} models`);
    }
    if (unit.leaders.length > 2) warnings.push('More than one Leader and one Support unit attached');
    return warnings;
  }

  function unitPoints(data, unit, copyNumber) {
    const sheet = findDatasheet(data, unit.faction, unit.sheet);
    const total = Object.values(unit.counts).reduce((a, b) => a + b, 0);
    const tiers = sheet.points.filter(
      (p) => copyNumber >= (p.unit_count_min || 1) && (p.unit_count_max == null || copyNumber <= p.unit_count_max),
    );
    const list = (tiers.length ? tiers : sheet.points).slice().sort((a, b) => a.models - b.models);
    const tier = list.find((p) => total <= p.models) || list[list.length - 1];
    return tier ? tier.cost : 0;
  }

  function armyPoints(data, army) {
    const copies = {};
    let total = 0;
    const faction = data.factions.find((f) => f.id === army.faction);
    const enhancements = faction.detachments.flatMap((d) => d.enhancements);
    for (const unit of army.units) {
      for (const part of [unit, ...unit.leaders]) {
        copies[part.sheet] = (copies[part.sheet] || 0) + 1;
        total += unitPoints(data, part, copies[part.sheet]);
        const e = part.enhancement && enhancements.find((x) => x.id === part.enhancement);
        if (e) total += e.cost;
      }
    }
    return total;
  }

  // All models in a unit including attached leaders; leaders come last.
  const allModels = (unit) => [...unit.models, ...unit.leaders.flatMap((l) => l.models)];

  const alive = (unit) => allModels(unit).filter((m) => m.w > 0);

  function strength(unit) {
    const models = allModels(unit);
    const left = models.filter((m) => m.w > 0);
    if (models.length === 1) {
      const m = models[0];
      return { destroyed: !left.length, atHalf: m.w > 0 && m.w * 2 <= m.max, belowStart: m.w < m.max };
    }
    return { destroyed: !left.length, atHalf: left.length > 0 && left.length * 2 <= models.length, belowStart: left.length < models.length };
  }

  // The model that must take the next damage: wounded bodyguard, bodyguard, wounded character, character.
  function nextModel(unit) {
    const models = alive(unit);
    const body = models.filter((m) => !m.character);
    const pool = body.length ? body : models;
    return pool.find((m) => m.w < m.max) || pool[0] || null;
  }

  // One failed save: excess damage on the model is lost.
  function applyDamage(unit, damage) {
    const m = nextModel(unit);
    if (m && damage > 0) m.w = Math.max(0, m.w - damage);
    return m;
  }

  // Mortal wounds are applied one at a time, so they carry over between models.
  function applyMortals(unit, amount) {
    for (let i = 0; i < amount; i++) applyDamage(unit, 1);
  }

  // Heal N wounds (Reanimation Protocols): damaged models first, then return destroyed non-Characters.
  function heal(unit, amount) {
    let healed = 0;
    while (healed < amount) {
      const models = allModels(unit);
      if (!models.some((m) => m.w > 0)) break;
      let m = models.find((x) => x.w > 0 && x.w < x.max);
      if (!m) m = models.find((x) => x.w === 0 && !x.character);
      if (!m) break;
      m.w += 1;
      healed++;
    }
    return healed;
  }

  // Toughness used against an attached unit: highest bodyguard T (19.02).
  function toughness(unit) {
    const models = alive(unit);
    const body = models.filter((m) => !m.character);
    const pool = body.length ? body : models.length ? models : allModels(unit);
    return Math.max(...pool.map((m) => m.T));
  }

  const keywords = (data, unit) => [
    ...new Set([unit, ...unit.leaders].flatMap((u) => findDatasheet(data, u.faction, u.sheet).keywords)),
  ];

  function attachLeader(data, army, bodyguardUid, leaderUid) {
    const bodyguard = army.units.find((u) => u.uid === bodyguardUid);
    const leader = army.units.find((u) => u.uid === leaderUid);
    if (!bodyguard || !leader || bodyguard === leader) return false;
    const sheet = findDatasheet(data, leader.faction, leader.sheet);
    if (!sheet.leads.includes(bodyguard.sheet) || leader.leaders.length) return false;
    bodyguard.leaders.push(leader);
    army.units = army.units.filter((u) => u !== leader);
    return true;
  }

  function detachLeader(army, bodyguardUid, leaderUid) {
    const bodyguard = army.units.find((u) => u.uid === bodyguardUid);
    const leader = bodyguard && bodyguard.leaders.find((l) => l.uid === leaderUid);
    if (!leader) return;
    bodyguard.leaders = bodyguard.leaders.filter((l) => l !== leader);
    army.units.push(leader);
  }

  const api = {
    findDatasheet, createUnit, setModelCount, loadoutWarnings, unitPoints, armyPoints, allModels, alive,
    strength, nextModel, applyDamage, applyMortals, heal, toughness, keywords, attachLeader, detachLeader,
  };
  root.WHArmy = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
