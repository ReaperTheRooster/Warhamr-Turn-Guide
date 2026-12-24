// The numbers needed for each step of an attack for Warhammer 40,000 11th edition (Core Rules 04-06, 13.08, 24).
(function (root) {
  'use strict';

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  // 05.02 wound table
  function woundTarget(strength, toughness) {
    if (strength >= toughness * 2) return 2;
    if (strength > toughness) return 3;
    if (strength === toughness) return 4;
    if (strength * 2 <= toughness) return 6;
    return 5;
  }

  const keyword = (weapon, id) => weapon.keywords.find((k) => k.id === id);

  // Returns the ability only if it applies to this target (24.01 target-restricted abilities).
  function ability(weapon, id, targetKeywords) {
    const has = (k) => targetKeywords.some((t) => t.toLowerCase() === String(k).toLowerCase());
    return weapon.keywords.find(
      (k) =>
        k.id === id &&
        !(k.excluded_target_keywords || []).some(has) &&
        !(k.required_target_keywords_any && !k.required_target_keywords_any.some(has)),
    );
  }

  /**
   * Work out every number the player needs for one weapon against one target.
   * attack:  { weapon: {range, stats, keywords}, weapons: number of models firing it }
   * target:  { T, Sv, invuln, W, models, keywords, fnp }
   * options: see defaults below
   */
  function profileAttack(attack, target, options) {
    const o = Object.assign(
      {
        phase: 'shooting', hitMod: 0, woundMod: 0, bsBonus: 0, apBonus: 0, strengthBonus: 0, attacksBonus: 0,
        cover: false, halfRange: false, stationary: false, charged: false, indirect: false, spotted: false,
        snap: false, bigGunsEngaged: false, rerollHits: 'none', rerollWounds: 'none', critHit: 6,
        lethal: false, sustained: 0, devastating: false, assaultGranted: false, heavyGranted: false,
      },
      options,
    );
    const w = attack.weapon;
    const kws = target.keywords || [];
    const notes = [];
    const ranged = w.range !== 'Melee';

    const torrent = !!ability(w, 'torrent', kws);
    const psychic = !!ability(w, 'psychic', kws);

    // Attacks
    let extra = o.attacksBonus;
    const rapid = ability(w, 'rapid-fire', kws);
    if (rapid && o.halfRange) { extra += Number(rapid.value); notes.push(`Rapid Fire: +${rapid.value} attacks`); }
    for (const id of ['blast', 'cleave']) {
      const k = ability(w, id, kws);
      if (!k) continue;
      const bonus = (Number(k.value) || 1) * Math.floor(target.models / 5);
      extra += bonus;
      if (bonus) notes.push(`${id === 'blast' ? 'Blast' : 'Cleave'}: +${bonus} attacks`);
    }

    // Hit roll. Cover and Plunging Fire change BS itself, so they sit outside the +/-1 cap.
    let skill = null;
    let hitNeeded = null;
    let hitMod = 0;
    if (!torrent) {
      skill = ranged ? w.stats.BS : w.stats.WS;
      let bs = skill - o.bsBonus;
      const ignoresCover = !!ability(w, 'ignores-cover', kws);
      const inCover = ranged && (o.cover || o.indirect);
      if (inCover && !ignoresCover) { bs += 1; notes.push('Cover: BS worsened by 1'); }
      if (inCover && ignoresCover) notes.push('Ignores Cover');
      hitMod = o.hitMod;
      if ((keyword(w, 'heavy') || o.heavyGranted) && ranged && o.stationary) { hitMod += 1; notes.push('Heavy: +1 to hit'); }
      if (o.bigGunsEngaged) { hitMod -= 1; notes.push('Engaged Monster/Vehicle: -1 to hit'); }
      hitMod = clamp(hitMod, -1, 1);
      if (psychic) { bs = Math.min(bs, skill); hitMod = Math.max(hitMod, 0); }
      // An unmodified 1 always fails and an unmodified 6 always hits.
      hitNeeded = clamp(bs - hitMod, 2, 6);
    }
    let critHit = o.critHit;
    let minUnmodifiedHit = 2;
    if (!torrent && o.indirect) {
      minUnmodifiedHit = o.stationary && o.spotted ? 4 : 6;
      notes.push(`Indirect: unmodified 1-${minUnmodifiedHit - 1} always fails, no hit re-rolls`);
    }
    if (o.snap) {
      minUnmodifiedHit = 6;
      critHit = 6;
      notes.push('Snap shooting: only unmodified 6s hit, no hit re-rolls');
    }
    if (hitNeeded !== null) hitNeeded = Math.min(6, Math.max(hitNeeded, minUnmodifiedHit));
    const rerollHits = o.indirect || o.snap ? 'none' : o.rerollHits;

    // Wound roll
    const strength = w.stats.S + o.strengthBonus;
    let woundMod = o.woundMod;
    if (keyword(w, 'lance') && o.charged) { woundMod += 1; notes.push('Lance: +1 to wound'); }
    woundMod = clamp(woundMod, -1, 1);
    const woundBase = woundTarget(strength, target.T);
    const hasKeyword = (name) => kws.some((t) => t.toLowerCase() === name.toLowerCase());
    const anti = w.keywords.filter((k) => k.id === 'anti' && k.target_keyword && hasKeyword(k.target_keyword));
    const critWound = anti.length ? Math.min(...anti.map((k) => k.threshold)) : 6;
    if (critWound < 6) notes.push(`Anti: critical wounds on ${critWound}+`);
    const woundNeeded = Math.min(clamp(woundBase - woundMod, 2, 6), critWound);
    const twin = !!ability(w, 'twin-linked', kws);
    const rerollWounds = twin ? 'fail' : o.rerollWounds;
    if (twin) notes.push('Twin-linked: re-roll failed wounds');

    // Save
    const ap = w.stats.AP - o.apBonus; // AP is stored as 0 or negative
    const armour = target.Sv - ap;
    const invuln = target.invuln || null;
    let saveNeeded = invuln ? Math.min(armour, invuln) : armour;
    saveNeeded = saveNeeded > 6 ? null : Math.max(2, saveNeeded);

    // Damage
    const melta = ability(w, 'melta', kws);
    let damageBonus = 0;
    if (melta && o.halfRange) { damageBonus = Number(melta.value); notes.push(`Melta: +${damageBonus} damage`); }

    const lethal = o.lethal || !!ability(w, 'lethal-hits', kws);
    const sustainedKw = ability(w, 'sustained-hits', kws);
    const sustained = sustainedKw ? sustainedKw.value : o.sustained;
    const devastating = o.devastating || !!ability(w, 'devastating-wounds', kws);
    if (ability(w, 'hazardous', kws)) notes.push('Hazardous: after attacking roll a D6 per weapon; 1-2 = 1 mortal wound (3 if Monster/Vehicle)');
    if (ability(w, 'precision', kws)) notes.push('Precision: you may allocate to a visible Character');
    if (ability(w, 'one-shot', kws)) notes.push('One Shot: once per battle');
    for (const k of w.keywords) {
      if (k.id === 'conversion' || k.id === 'hunter' || (k.id === 'anti' && !k.target_keyword)) {
        notes.push(`${k.id.toUpperCase()} is not applied here. Check the datasheet.`);
      }
    }

    return {
      attacksValue: w.stats.A, extraAttacks: extra, weapons: attack.weapons,
      torrent, skill, hitNeeded, hitMod, minUnmodifiedHit, critHit, rerollHits, lethal, sustained,
      strength, toughness: target.T, woundNeeded, woundMod, critWound, rerollWounds, devastating,
      ap, saveNeeded, usingInvuln: !!invuln && invuln < armour,
      damageValue: w.stats.D, damageBonus, fnp: target.fnp || null, notes,
    };
  }

  // How many attack dice to pick up. A random Attacks value is rolled once per weapon first.
  function attackDice(p) {
    if (typeof p.attacksValue === 'number') return { total: p.weapons * (p.attacksValue + p.extraAttacks), formula: null };
    const each = p.extraAttacks ? `${p.attacksValue} + ${p.extraAttacks}` : String(p.attacksValue);
    return { total: null, formula: p.weapons === 1 ? each : `${p.weapons} × (${each})` };
  }

  const api = { woundTarget, profileAttack, attackDice };
  root.WHRules = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
