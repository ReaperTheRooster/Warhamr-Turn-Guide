// Calculator: the numbers to roll for each step, then recording the damage.
(function (root) {
  'use strict';

  const UI = root.WHUI;
  const Army = root.WHArmy;
  const Rules = root.WHRules;
  const { esc, button } = UI;

  const calc = () => UI.screen.calc;
  const other = (side) => (side === 'me' ? 'them' : 'me');

  const isSidearm = (p) => p.keywords.some((k) => k.id === 'pistol' || k.id === 'close-quarters');

  // Every weapon profile the unit carries, with how many of it are still alive to use it.
  // The unit's main weapon comes first: not a sidearm, then the most carriers.
  function weaponChoices(unit, melee) {
    const list = [unit, ...unit.leaders].flatMap((part) => {
      const faction = UI.faction(part.faction);
      return Object.entries(part.loadout).flatMap(([model, items]) => {
        const total = part.counts[model];
        const living = part.models.filter((m) => m.name === model && m.w > 0).length;
        return Object.entries(items).flatMap(([id, n]) => {
          const weapon = faction.weapons[id];
          if (!weapon || !n || !living) return [];
          return weapon.profiles
            .map((p, i) => ({ p, i }))
            .filter(({ p }) => (p.range === 'Melee') === melee)
            .map(({ p, i }) => ({
              key: `${part.uid}|${model}|${id}|${i}`,
              label: `${p.name.includes(weapon.name) ? p.name : `${weapon.name}: ${p.name}`} (${model})`,
              profile: p,
              count: Math.min(n, Math.ceil((n * living) / total)),
              keywords: UI.sheet(part).keywords,
            }));
        });
      });
    });
    return list.sort((a, b) => Number(isSidearm(a.profile)) - Number(isSidearm(b.profile)) || b.count - a.count);
  }

  // Target: a unit in the other army, or any datasheet picked from the list.
  function targetChoices(side) {
    const army = UI.state.armies[other(side)];
    return [
      ...army.units.filter((u) => Army.alive(u).length).map((u) => [`unit:${u.uid}`, `${[u.name, ...u.leaders.map((l) => l.name)].join(' + ')} (in battle)`]),
      ...UI.data.factions.flatMap((f) => f.units.map((s) => [`sheet:${f.id}:${s.id}`, `${f.name}: ${s.name}`])),
    ];
  }

  function targetStats(side, value) {
    const [kind, a, b] = value.split(':');
    if (kind === 'unit') {
      const unit = UI.unitByUid(other(side), a);
      if (unit) {
        const m = Army.nextModel(unit) || Army.allModels(unit)[0];
        return { unit, T: Army.toughness(unit), Sv: m.Sv, invuln: m.invuln, W: m.max, models: Army.alive(unit).length,
          keywords: Army.keywords(UI.data, unit), fnp: fnpOf(UI.sheet(unit)) };
      }
    }
    const sheet = Army.findDatasheet(UI.data, a, b) || UI.data.factions[0].units[0];
    const p = sheet.profiles[0];
    return { unit: null, T: p.T, Sv: p.Sv, invuln: p.invuln_sv, W: p.W, models: sheet.models.reduce((n, m) => n + m.min, 0),
      keywords: sheet.keywords, fnp: fnpOf(sheet) };
  }

  const fnpOf = (sheet) => {
    const a = sheet.abilities.find((x) => x.id === 'feel-no-pain');
    return a ? Number(a.value) || null : null;
  };

  // Modifiers that follow from the game: movement, charging and my army rule.
  function automatic(side, unit, targetUnit, weapon) {
    const rule = UI.state.armyRule;
    const melee = weapon.profile.range === 'Melee';
    const auto = { options: {}, target: {}, notes: [] };
    if (unit.flags.move === 'stationary') auto.options.stationary = true;
    if (unit.flags.charged) auto.options.charged = true;
    const battleline = (u) => Army.keywords(UI.data, u).includes('Battleline');
    if (side === 'me' && UI.state.armies.me.faction === 'adeptus-mechanicus') {
      if (rule === 'protector' && !melee) {
        Object.assign(auto.options, { bsBonus: 1, heavyGranted: true });
        auto.notes.push('Protector: ranged BS +1, weapons gain Heavy');
      }
      if (rule === 'conqueror') {
        if (melee) { auto.options.bsBonus = 1; auto.notes.push('Conqueror: WS +1'); }
        if (battleline(unit)) { auto.options.apBonus = 1; auto.notes.push('Conqueror (Battleline): AP improved by 1'); }
      }
    }
    if (side === 'them' && targetUnit) {
      if (rule === 'protector' && melee && UI.state.armies.me.faction === 'adeptus-mechanicus' && battleline(targetUnit)) {
        auto.options.hitMod = -1;
        auto.notes.push('Protector (Battleline target): -1 to hit');
      }
      if (rule === 'waaagh' && UI.state.armies.me.faction === 'orks') {
        auto.target.invuln = Math.min(5, targetUnit.models[0].invuln || 5);
        auto.notes.push('Waaagh!: target has a 5+ invulnerable save');
      }
    }
    if (side === 'them' && targetUnit && !melee && root.WHGame.activeOn(UI.state, 'smokescreen', targetUnit)) {
      auto.options.cover = true;
      auto.notes.push('Smokescreen: target has cover');
    }
    return auto;
  }

  const TOGGLES = [
    ['cover', 'Target in cover'], ['halfRange', 'Within half range'], ['stationary', 'Attacker stationary'], ['charged', 'Attacker charged'],
    ['indirect', 'Indirect shooting'], ['spotted', 'Target seen by a friend'], ['snap', 'Snap shooting (Overwatch)'],
    ['bigGunsEngaged', 'Engaged Monster/Vehicle'], ['lethal', 'Grant Lethal Hits'], ['devastating', 'Grant Devastating Wounds'],
  ];
  const NUMBERS = [
    ['hitMod', 'Hit roll +/-'], ['woundMod', 'Wound roll +/-'], ['bsBonus', 'BS/WS improve'], ['apBonus', 'AP improve'],
    ['strengthBonus', 'Strength +/-'], ['attacksBonus', 'Extra attacks per weapon'], ['sustained', 'Grant Sustained Hits'],
  ];
  const REROLLS = [['none', 'None'], ['ones', "Re-roll 1s"], ['fail', 'Re-roll failures']];

  // Gather the current selections and run the numbers.
  function current() {
    const c = calc();
    const side = c.side || (UI.state.turn === 'them' ? 'them' : 'me');
    const units = UI.state.armies[side].units.filter((u) => Army.alive(u).length);
    const unit = units.find((u) => u.uid === c.unit) || units[0];
    if (!unit) return { side, units };
    const melee = c.melee ?? UI.state.phase === 4;
    const weapons = weaponChoices(unit, melee);
    const weapon = weapons.find((w) => w.key === c.weapon) || weapons[0];
    const targets = targetChoices(side);
    const targetValue = targets.some(([v]) => v === c.target) ? c.target : targets[0][0];
    const target = targetStats(side, targetValue);
    if (!weapon) return { side, units, unit, melee, weapons, targets, targetValue, target };

    const auto = automatic(side, unit, target.unit, weapon);
    const options = Object.assign({}, auto.options);
    for (const [k] of TOGGLES) if (c[k] !== undefined) options[k] = c[k];
    for (const [k] of NUMBERS) if (c[k]) options[k] = (options[k] || 0) + Number(c[k]);
    options.rerollHits = c.rerollHits || 'none';
    options.rerollWounds = c.rerollWounds || 'none';
    if (c.critHit) options.critHit = Number(c.critHit);

    const stats = Object.assign({}, target, auto.target);
    for (const k of ['T', 'Sv', 'invuln', 'models', 'fnp']) if (c[`t_${k}`] !== undefined && c[`t_${k}`] !== '') stats[k] = Number(c[`t_${k}`]);
    const count = c.count !== undefined && c.count !== '' ? Number(c.count) : weapon.count;
    const profile = Rules.profileAttack({ weapon: weapon.profile, weapons: count }, stats, options);
    profile.notes.unshift(...auto.notes);
    return { side, units, unit, melee, weapons, weapon, targets, targetValue, target: stats, options, count, profile };
  }

  // One large number, with the things to watch for while rolling it.
  const step = (label, value, hints = [], detail = '') => `<div class="step-number">
      <span>${esc(label)}</span><b>${esc(value)}</b>${detail ? `<i>${esc(detail)}</i>` : ''}
      ${hints.filter(Boolean).map((h) => `<em>${esc(h)}</em>`).join('')}</div>`;
  const need = (n) => (n === null ? 'NONE' : `${n}+`);
  const REROLL_HINT = { ones: 're-roll 1s', fail: 're-roll fails' };

  function results(c) {
    const p = c.profile;
    const dice = Rules.attackDice(p);
    const sixes = p.critHit < 6 ? `${p.critHit}+` : '6s';
    const damage = `${p.damageValue}${p.damageBonus ? `+${p.damageBonus}` : ''}`;
    return `<div class="steps-row">
        ${dice.total === null ? step('Attacks', dice.formula, [], 'roll for number of dice') : step('Roll', dice.total, [], dice.total === 1 ? 'die' : 'dice')}
        ${p.torrent
          ? step('Hit', 'AUTO', [], 'no hit roll')
          : step('Hit on', need(p.hitNeeded), [REROLL_HINT[p.rerollHits], p.lethal && `${sixes}: auto-wound`, p.sustained && `${sixes}: +${p.sustained} hit`])}
        ${step('Wound on', need(p.woundNeeded), [REROLL_HINT[p.rerollWounds], p.devastating && `${p.critWound < 6 ? `${p.critWound}+` : '6s'}: mortal wounds`], `S${p.strength} vs T${p.toughness}`)}
        ${step(c.side === 'me' ? 'They save on' : 'You save on', need(p.saveNeeded), [], p.saveNeeded === null ? 'no save possible' : p.usingInvuln ? 'invulnerable' : `AP ${p.ap}`)}
        ${step('Damage', damage, [p.fnp && `then ${p.fnp}+ ignores each wound`], 'per failed save')}
      </div>
      ${p.notes.length ? `<ul class="notes">${p.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      ${c.target.unit ? record(p) : ''}`;
  }

  // Record the outcome of real dice against a unit that is in the battle.
  function record(p) {
    const fixed = typeof p.damageValue === 'number' ? p.damageValue + p.damageBonus : '';
    const number = (id, label, value) => `<label>${label} <input id="${id}" type="number" min="0" inputmode="numeric" value="${value}"></label>`;
    return `<div class="card"><h3>Record the result</h3><div class="row">
        ${number('r-saves', 'Failed saves', '')}
        ${number('r-damage', 'Damage each', fixed)}
        ${p.devastating ? number('r-critical', 'Critical wounds', '') : ''}
        ${button('Apply to target', 'applyResult', {}, 'primary')}
      </div></div>`;
  }

  UI.views.calc = () => {
    const c = current();
    const sideButtons = `<div class="row">${button('My attacks', 'calcSide', { side: 'me' }, c.side === 'me' ? 'on' : '')}
      ${button("Opponent's attacks", 'calcSide', { side: 'them' }, c.side === 'them' ? 'on' : '')}
      ${button('Ranged', 'calcMelee', { melee: '' }, c.melee ? '' : 'on')} ${button('Melee', 'calcMelee', { melee: '1' }, c.melee ? 'on' : '')}</div>`;
    if (!c.unit) return `${sideButtons}<p class="muted">Add units to ${c.side === 'me' ? 'your' : "your opponent's"} army first (Armies tab).</p>`;
    const sel = (id, label, list, value) => `<label>${label} <select id="c-${id}" data-change="calc" data-key="${id}">${UI.options(list, value)}</select></label>`;
    const num = (id, label, value, placeholder = '') => `<label>${label} <input id="c-${id}" type="number" data-change="calc" data-key="${id}" value="${esc(value)}" placeholder="${esc(placeholder)}"></label>`;
    const state = calc();
    return `${sideButtons}
      <div class="card form">
        ${sel('unit', 'Attacker', c.units.map((u) => [u.uid, u.name]), c.unit.uid)}
        ${c.weapon ? sel('weapon', 'Weapon', c.weapons.map((w) => [w.key, `${w.count}× ${w.label}`]), c.weapon.key) : `<p class="warn">No ${c.melee ? 'melee' : 'ranged'} weapons.</p>`}
        ${sel('target', 'Target', c.targets, c.targetValue)}
        ${c.weapon ? num('count', 'Weapons firing', state.count ?? '', c.weapon.count) : ''}
      </div>
      ${c.profile ? results(c) : ''}
      ${c.profile ? `<details ${UI.screen.open.mods ? 'open' : ''}><summary data-act="details" data-key="mods">Modifiers and target overrides</summary>
        <div class="grid">${TOGGLES.map(([k, label]) => `<label><input type="checkbox" data-change="calc" data-key="${k}"${c.options[k] ? ' checked' : ''}> ${label}</label>`).join('')}</div>
        <div class="grid">${NUMBERS.map(([k, label]) => num(k, label, state[k] ?? '', '0')).join('')}
          ${sel('rerollHits', 'Hit re-rolls', REROLLS, state.rerollHits || 'none')}
          ${sel('rerollWounds', 'Wound re-rolls', REROLLS, state.rerollWounds || 'none')}
          ${sel('critHit', 'Critical hit on', [['6', '6'], ['5', '5+']], state.critHit || '6')}
          ${['T', 'Sv', 'invuln', 'models', 'fnp'].map((k) => num(`t_${k}`, `Target ${{ T: 'Toughness', Sv: 'Save', invuln: 'Invuln', models: 'models', fnp: 'Feel No Pain' }[k]}`, state[`t_${k}`] ?? '', c.target[k] ?? '–')).join('')}
        </div>${button('Reset modifiers', 'calcReset')}</details>` : ''}`;
  };

  UI.actions.calc = (d, el) => {
    const c = calc();
    c[d.key] = el.type === 'checkbox' ? el.checked : el.value;
    if (d.key === 'unit') { delete c.weapon; delete c.count; }
    if (d.key === 'weapon') delete c.count;
    if (d.key === 'target') for (const k of ['T', 'Sv', 'invuln', 'models', 'fnp']) delete c[`t_${k}`];
  };
  UI.actions.calcSide = (d) => {
    UI.screen.calc = { side: d.side, melee: calc().melee };
  };
  UI.actions.calcMelee = (d) => {
    const c = calc();
    c.melee = !!d.melee;
    delete c.weapon;
    delete c.count;
  };
  UI.actions.calcReset = () => {
    const { side, unit, weapon, target, melee } = calc();
    UI.screen.calc = { side, unit, weapon, target, melee };
  };
  UI.actions.applyResult = () => {
    const c = current();
    if (!c.target.unit) return;
    const read = (id) => Math.max(0, Math.floor(Number(document.getElementById(id)?.value) || 0));
    const [saves, damage, critical] = ['r-saves', 'r-damage', 'r-critical'].map(read);
    if (!(saves + critical) || !damage) {
      UI.screen.message = 'Enter the failed saves and the damage first.';
      return;
    }
    UI.change((g) => {
      const unit = g.armies[other(c.side)].units.find((u) => u.uid === c.target.unit.uid);
      // Devastating Wounds: each critical wound damages one model only, like a failed save (24.10).
      for (let i = 0; i < saves + critical; i++) Army.applyDamage(unit, damage);
      root.WHGame.log(g, `${c.unit.name} → ${unit.name}: ${saves} failed save(s)${critical ? `, ${critical} critical` : ''} at ${damage} damage`);
    });
    UI.screen.message = 'Damage recorded. Undo is on the Turn Guide.';
  };

  // Open the calculator for a unit from the turn guide.
  UI.actions.attack = (d) => {
    UI.screen.calc = { side: d.side, unit: d.unit, melee: !!d.melee, target: calc().target };
    UI.screen.view = 'calc';
  };
  UI.actions.targetSheet = (d) => {
    UI.screen.calc = { side: 'me', target: `sheet:${d.faction}:${d.sheet}` };
    UI.screen.view = 'calc';
  };
})(window);
