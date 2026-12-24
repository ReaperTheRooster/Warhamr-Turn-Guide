// Turn guide: score bar, phase checklist, army rule, stratagems and unit actions.
(function (root) {
  'use strict';

  const UI = root.WHUI;
  const Army = root.WHArmy;
  const Game = root.WHGame;
  const Rules = root.WHRules;
  const { PHASES, STEPS, ARMY_RULES } = root.WHContent;
  const { esc, button } = UI;
  const { PHASE_ICONS, emblem } = root.WHArt;

  function scoreBar(g) {
    const side = (who, label) => `<div class="score"><b>${emblem(g.armies[who].faction)}${label}</b>
      <span>CP <strong>${g.cp[who]}</strong> ${button('−', 'cp', { side: who, n: -1 })}${button('+', 'cp', { side: who, n: 1 })}</span>
      ${['primary', 'secondary'].map((k) => `<span>${k === 'primary' ? 'Primary' : 'Secondary'} <strong>${g.vp[who][k]}</strong> ${button('−', 'vp', { side: who, kind: k, n: -1 })}${button('+', 'vp', { side: who, kind: k, n: 1 })}</span>`).join('')}
      <span>VP <strong>${Game.totalVp(g, who)}</strong></span></div>`;
    return `<div class="scores">${side('me', 'Me')}${side('them', 'Opponent')}</div>`;
  }

  function armyRule(g) {
    const rule = ARMY_RULES[g.armies.me.faction];
    const once = g.armies.me.faction === 'orks' || g.armies.me.faction === 'adeptus-astartes';
    return `<section class="card"><h3>${esc(rule.title)}</h3><p>${esc(rule.summary)}</p>
      <div class="row">${rule.choices
        .map((c) => {
          const spent = once && g.armyRuleUsed.includes(c.id) && g.armyRule !== c.id;
          return button(`${esc(c.name)}${spent ? ' (used)' : ''}`, 'armyRule', { id: c.id }, g.armyRule === c.id ? 'on' : spent ? 'spent' : '');
        })
        .join('')}</div>
      ${rule.choices.filter((c) => c.id === g.armyRule && c.summary).map((c) => `<p><b>Active:</b> ${esc(c.summary)}</p>`).join('')}</section>`;
  }

  function checklist(g) {
    const phase = Game.phaseId(g);
    return `<section class="card"><h3>${PHASE_ICONS[phase]}${g.turn === 'me' ? 'My' : "Opponent's"} ${PHASES[g.phase].name} phase</h3>
      ${STEPS[phase][g.turn === 'me' ? 'mine' : 'theirs']
        .map((text, i) => {
          const key = `${g.round}-${g.turn}-${phase}-${i}`;
          return `<label class="step"><input type="checkbox" data-change="check" data-key="${key}"${g.checks[key] ? ' checked' : ''}> <span>${esc(text)}</span></label>`;
        })
        .join('')}</section>`;
  }

  function stratagems(g) {
    const list = Game.availableStratagems(g, UI.data);
    const units = g.armies.me.units.filter((u) => Army.alive(u).length);
    return `<section class="card"><h3>Stratagems now</h3>${list
      .map((s) => {
        const chosen = units.find((u) => u.uid === UI.screen.open[`target-${s.id}`]) || null;
        const extra = !!UI.screen.open[`extra-${s.id}`];
        const block = Game.stratagemBlock(g, UI.data, s, chosen, extra);
        return `<div class="strat"><div><b>${esc(s.name)}</b> <span class="badge">${s.cp + (extra ? s.extraCp || 0 : 0)} CP</span>
          ${s.detachment ? `<span class="muted">${esc(s.detachment)}</span>` : ''}
          <p>${s.text ? esc(s.text) : `Detachment stratagem${s.keywords.length ? ` for ${esc(s.keywords.join(' / '))}` : ''}. See your codex for the effect.`}</p>
          ${s.extraCp ? `<label><input type="checkbox" data-change="stratExtra" data-id="${s.id}"${extra ? ' checked' : ''}> +${s.extraCp} CP: ${esc(s.extraLabel)}</label>` : ''}</div>
          <div class="row"><select id="t-${s.id}" data-change="stratTarget" data-id="${s.id}">${UI.options([['', 'No unit / not tracked'], ...units.map((u) => [u.uid, u.name])], chosen ? chosen.uid : '')}</select>
          ${block ? `<span class="muted">${esc(block)}</span>` : button('Use', 'stratagem', { id: s.id }, 'primary')}</div></div>`;
      })
      .join('') || '<p class="muted">None for this phase.</p>'}</section>`;
  }

  // Buttons shown on each unit for the current phase.
  function controls(g, side, unit) {
    const active = g.turn === side;
    const ids = { side, unit: unit.uid };
    const flag = (name, label) => button(label, 'flag', { ...ids, flag: name }, unit.flags[name] ? 'on' : '');
    const move = (value, label) => button(label, 'move', { ...ids, move: value }, unit.flags.move === value ? 'on' : '');
    const faction = g.armies[side].faction;
    const fellBack = unit.flags.move === 'fallback';
    const advanced = unit.flags.move === 'advance';
    const phase = Game.phaseId(g);
    // A unit in reserves can only arrive (in my turn, or theirs with Rapid Ingress).
    if (unit.flags.reserves) return phase === 'movement' ? move('ingress', 'Arrive (Ingress)') : '';
    switch (phase) {
      case 'command': {
        const parts = [];
        if (active && Game.needsBattleShock(unit)) {
          const ld = Math.min(...[unit, ...unit.leaders].map((u) => UI.sheet(u).profiles[0].Ld));
          parts.push(`<span class="warn">Battle-shock test (Ld ${ld}+)${unit.flags.tested ? ' ✓' : ''}</span>`,
            button('Roll 2D6', 'shockRoll', { ...ids, ld }), button('Passed', 'shock', { ...ids, pass: '1' }), button('Failed', 'shock', { ...ids, pass: '' }));
        }
        if (active && faction === 'necrons' && Army.strength(unit).belowStart && !Army.strength(unit).destroyed &&
            UI.sheet(unit).abilities.some((a) => a.id.startsWith('reanimation-protocols'))) {
          parts.push(unit.flags.reanimated ? '<span class="muted">Reanimated this turn</span>' : button('Reanimate D3 (end of phase)', 'reanimate', ids, 'primary'));
        }
        return parts.join('');
      }
      case 'movement':
        if (!active) return '';
        return move('stationary', 'Stationary') + move('normal', 'Normal') + move('advance', 'Advance') + move('fallback', 'Fall back') +
          button('To reserves', 'reserve', ids);
      case 'shooting':
        if (!active) return '';
        return (fellBack && !(faction === 'adeptus-astartes' && g.armyRule === 'tactical') ? '<span class="warn">Fell back: cannot shoot</span>' : '') +
          (advanced ? '<span class="warn">Advanced: Assault weapons only</span>' : '') +
          button('Shoot…', 'attack', ids, 'primary') + flag('shot', 'Done shooting');
      case 'charge': {
        if (!active) return '';
        const mine = side === 'me';
        const canAdvanceCharge = mine && (g.armyRule === 'waaagh' || g.armyRule === 'assault');
        const canFallbackCharge = mine && g.armyRule === 'tactical';
        if ((advanced && !canAdvanceCharge) || (fellBack && !canFallbackCharge)) {
          return `<span class="warn">${advanced ? 'Advanced' : 'Fell back'}: cannot charge</span>`;
        }
        return button('Roll charge 2D6', 'chargeRoll', ids) + (unit.flags.chargeRoll ? `<b>${unit.flags.chargeRoll}"</b>` : '') + flag('charged', 'Charge made');
      }
      case 'fight':
        return button('Fight…', 'attack', { ...ids, melee: '1' }, 'primary') + flag('fought', 'Has fought');
      default:
        return '';
    }
  }

  function unitList(g, side, title, collapsed) {
    const units = g.armies[side].units;
    const phase = Game.phaseId(g);
    const cards = units.map((u) => UI.unitCard(side, u, Army.strength(u).destroyed ? '' : controls(g, side, u), phase)).join('');
    const empty = '<p class="muted">No units yet. Build this army on the Armies tab.</p>';
    if (!collapsed) return `<section><h3>${title}</h3>${cards || empty}</section>`;
    const key = `list-${side}`;
    return `<section>${button(`${UI.screen.open[key] ? '▾' : '▸'} ${title} (${units.length})`, 'toggle', { key }, 'link')}${UI.screen.open[key] ? cards || empty : ''}</section>`;
  }

  function startScreen(g) {
    const army = (side, label) => {
      const { faction, units } = g.armies[side];
      return `<div class="army">${emblem(faction, 'emblem huge')}<b>${label}</b><span>${esc(UI.faction(faction).name)}</span>
        <span class="muted">${units.length} unit${units.length === 1 ? '' : 's'}</span></div>`;
    };
    return `<section class="hero"><h2>Prepare for battle</h2></section>
      <section class="card versus">${army('me', 'My army')}<strong>VS</strong>${army('them', 'Opponent')}</section>
      <p class="center">Build both armies on the <b>Armies</b> tab, then choose who takes the first turn.</p>
      <div class="row center">${button('I go first', 'start', { first: 'me' }, 'primary')} ${button('Opponent goes first', 'start', { first: 'them' }, 'primary')}</div>`;
  }

  UI.views.battle = () => {
    const g = UI.state;
    if (!g.started) return startScreen(g);
    const active = g.turn;
    return `<div class="turnbar">
        <b>Battle round ${g.round}/${Game.MAX_ROUNDS} · ${active === 'me' ? 'My turn' : "Opponent's turn"}</b>
        <ol>${PHASES.map((p, i) => `<li class="${i === g.phase ? 'on' : i < g.phase ? 'past' : ''}">${PHASE_ICONS[p.id]}<span>${p.name}</span></li>`).join('')}</ol>
        <div class="row">${button('↶ Undo', 'undo')} ${g.over ? '<b>Battle over</b>' : button(g.phase === PHASES.length - 1 ? 'End turn →' : 'Next phase →', 'next', {}, 'primary')}</div>
      </div>
      ${scoreBar(g)}
      <div class="split battle">
        <div>${checklist(g)}${armyRule(g)}${stratagems(g)}</div>
        <div>${unitList(g, 'me', 'My units', false)}${unitList(g, 'them', 'Opponent units', true)}</div>
      </div>`;
  };

  const inUnit = (d, fn) =>
    UI.change((g) => {
      const unit = g.armies[d.side].units.find((u) => u.uid === d.unit);
      if (unit) fn(unit, g);
    });

  UI.actions.start = (d) => UI.change((g) => Game.startBattle(g, d.first));
  UI.actions.next = () => {
    UI.change((g) => Game.nextPhase(g));
    UI.screen.calc = {};
    UI.screen.result = null;
  };
  UI.actions.cp = (d) => UI.change((g) => Game.changeCp(g, d.side, Number(d.n), 'manual'));
  UI.actions.vp = (d) =>
    UI.change((g) => {
      g.vp[d.side][d.kind] = Math.max(0, g.vp[d.side][d.kind] + Number(d.n));
    });
  UI.actions.check = (d, el) =>
    UI.change((g) => {
      g.checks[d.key] = el.checked;
    });
  UI.actions.armyRule = (d) => UI.change((g) => Game.setArmyRule(g, d.id));
  UI.actions.stratTarget = (d, el) => {
    UI.screen.open[`target-${d.id}`] = el.value;
  };
  UI.actions.stratExtra = (d, el) => {
    UI.screen.open[`extra-${d.id}`] = el.checked;
  };
  UI.actions.stratagem = (d) => {
    UI.change((g) => {
      const strat = Game.availableStratagems(g, UI.data).find((s) => s.id === d.id);
      const unit = g.armies.me.units.find((u) => u.uid === UI.screen.open[`target-${d.id}`]) || null;
      const block = Game.useStratagem(g, UI.data, strat, unit, !!UI.screen.open[`extra-${d.id}`]);
      if (block) UI.screen.message = block;
      else if (d.id === 'fire-overwatch') {
        UI.screen.calc = { side: 'me', unit: unit.uid, melee: false, snap: true };
        UI.screen.result = null;
        UI.screen.view = 'calc';
      }
    });
  };
  UI.actions.move = (d) =>
    inUnit(d, (unit) => {
      if (d.move === 'ingress') return Game.arrive(unit);
      // Only Orks re-roll advances, so pressing Advance again keeps the first roll for everyone else.
      const rolled = unit.flags.move === 'advance' && UI.state.armies[d.side].faction !== 'orks';
      unit.flags.move = d.move;
      if (d.move === 'advance' && !rolled) unit.flags.advanceRoll = Rules.rollDice('D6', Math.random);
    });
  UI.actions.reserve = (d) =>
    inUnit(d, (unit) => {
      unit.flags.reserves = true;
      delete unit.flags.move;
    });
  UI.actions.flag = (d) =>
    inUnit(d, (unit) => {
      unit.flags[d.flag] = !unit.flags[d.flag];
    });
  UI.actions.chargeRoll = (d) =>
    inUnit(d, (unit, g) => {
      unit.flags.chargeRoll = Rules.rollDice('2D6', Math.random);
      Game.log(g, `${unit.name} rolled ${unit.flags.chargeRoll}" to charge`);
    });
  UI.actions.shock = (d) => inUnit(d, (unit, g) => Game.battleShock(g, unit, !!d.pass));
  UI.actions.shockRoll = (d) =>
    inUnit(d, (unit, g) => {
      const roll = Rules.rollDice('2D6', Math.random);
      Game.battleShock(g, unit, roll >= Number(d.ld));
      UI.screen.message = `${unit.name} rolled ${roll} against Leadership ${d.ld}+: ${unit.shocked ? 'battle-shocked' : 'passed'}.`;
    });
  UI.actions.reanimate = (d) =>
    inUnit(d, (unit, g) => {
      const roll = Rules.rollDice('D3', Math.random);
      const healed = Army.heal(unit, roll);
      unit.flags.reanimated = true;
      Game.log(g, `${unit.name} reanimated: rolled ${roll}, healed ${healed}`);
      UI.screen.message = `${unit.name}: rolled ${roll}, healed ${healed} wound(s).`;
    });
})(window);
