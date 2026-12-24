// Game state: rounds, turns, phases, CP, VP, stratagems and unit status.
(function (root) {
  'use strict';

  const node = typeof module !== 'undefined';
  const { PHASES, CORE_STRATAGEMS, ARMY_RULES } = node ? require('./content.js') : root.WHContent;
  const Army = node ? require('./army.js') : root.WHArmy;

  const MAX_ROUNDS = 5;

  const newArmy = (faction) => ({ faction, detachments: [], units: [] });

  function newGame(mine = 'adeptus-astartes', theirs = 'orks') {
    return {
      version: 1, battleSize: 2000,
      armies: { me: newArmy(mine), them: newArmy(theirs) },
      started: false, over: false,
      round: 1, first: 'me', turn: 'me', phase: 0,
      cp: { me: 0, them: 0 },
      vp: { me: { primary: 0, secondary: 0 }, them: { primary: 0, secondary: 0 } },
      armyRule: null, armyRuleUsed: [], armyRulePicked: '', waaaghTurns: 0,
      used: [], // stratagem uses: { id, unit, round, turn, phase }
      checks: {}, log: [],
    };
  }

  const phaseId = (g) => PHASES[g.phase].id;
  const stamp = (g) => `R${g.round} ${g.turn === 'me' ? 'My' : 'Their'} ${PHASES[g.phase].name}`;
  const log = (g, text) => g.log.unshift(`${stamp(g)}: ${text}`);

  function changeCp(g, side, amount, reason) {
    g.cp[side] = Math.max(0, g.cp[side] + amount);
    if (reason) log(g, `${side === 'me' ? 'My' : 'Their'} CP ${amount > 0 ? '+' : ''}${amount} (${reason}) → ${g.cp[side]}`);
  }

  function enterCommand(g) {
    changeCp(g, 'me', 1, 'Command phase');
    changeCp(g, 'them', 1, 'Command phase');
  }

  function startBattle(g, first) {
    Object.assign(g, { started: true, over: false, round: 1, first, turn: first, phase: 0 });
    for (const side of ['me', 'them']) {
      for (const u of g.armies[side].units) u.flags = u.startsInReserves ? { reserves: true } : {};
    }
    enterCommand(g);
  }

  function resetTurnFlags(g) {
    for (const side of ['me', 'them']) {
      for (const u of g.armies[side].units) u.flags = u.flags.reserves ? { reserves: true } : {};
    }
  }

  function nextPhase(g) {
    if (g.over) return;
    if (g.phase < PHASES.length - 1) {
      g.phase++;
      return;
    }
    const second = g.first === 'me' ? 'them' : 'me';
    if (g.turn === second) {
      if (g.round >= MAX_ROUNDS) {
        g.over = true;
        log(g, 'Battle ended');
        return;
      }
      g.round++;
      // Doctrina Imperatives last one battle round.
      if (g.armies.me.faction === 'adeptus-mechanicus') g.armyRule = null;
    }
    g.turn = g.turn === 'me' ? 'them' : 'me';
    g.phase = 0;
    resetTurnFlags(g);
    // Combat Doctrines last until my next Command phase.
    if (g.turn === 'me' && g.armies.me.faction === 'adeptus-astartes') g.armyRule = null;
    // War Cry lasts until the end of the turn after the one it was called in.
    if (g.armyRule === 'waaagh' && --g.waaaghTurns < 0) g.armyRule = null;
    enterCommand(g);
  }

  // Choosing the active rule again switches it off. A mis-click in the same phase is not counted as a use.
  function setArmyRule(g, choice) {
    if (choice === g.armyRule) {
      if (g.armyRulePicked === stamp(g)) g.armyRuleUsed.splice(g.armyRuleUsed.lastIndexOf(choice), 1);
      g.armyRule = null;
      return;
    }
    g.armyRule = choice;
    g.armyRulePicked = stamp(g);
    if (choice === 'waaagh') g.waaaghTurns = 1;
    g.armyRuleUsed.push(choice);
    log(g, `Army rule: ${choice}`);
  }

  // Why a stratagem cannot be used right now, or null if it can.
  function stratagemBlock(g, data, strat, unit, extra) {
    const cost = strat.cp + (extra ? strat.extraCp || 0 : 0);
    if (g.cp.me < cost) return `Needs ${cost} CP`;
    if (strat.phases && !strat.phases.includes(phaseId(g))) return 'Wrong phase';
    if (strat.turn === 'your-turn' && g.turn !== 'me') return 'Your turn only';
    if (strat.turn === 'opponent-turn' && g.turn !== 'them') return "Opponent's turn only";
    if (strat.minRound && g.round < strat.minRound) return `From battle round ${strat.minRound}`;
    const now = (u) => u.round === g.round && u.turn === g.turn && u.phase === g.phase;
    if (g.used.some((u) => u.id === strat.id && now(u))) return 'Already used this phase';
    if (strat.oncePerBattle && g.used.some((u) => u.id === strat.id)) return 'Already used this battle';
    if (strat.needsUnit && !unit) return 'Choose a unit';
    if (unit) {
      if (unit.shocked) return 'Unit is battle-shocked';
      if (strat.id === 'rapid-ingress' && !unit.flags.reserves) return 'Unit is not in reserves';
      if (strat.id !== 'rapid-ingress' && unit.flags.reserves) return 'Unit is in reserves';
      if (g.used.some((u) => u.unit === unit.uid && now(u))) return 'Unit already targeted this phase';
      const kws = Army.keywords(data, unit).map((k) => k.toLowerCase());
      const has = (k) => kws.includes(k.toLowerCase());
      if (strat.keywords && strat.keywords.length && !strat.keywords.some(has)) return `Needs ${strat.keywords.join(' or ')}`;
      if (strat.excludeKeywords && strat.excludeKeywords.some(has)) return `Not for ${strat.excludeKeywords.join(' or ')}`;
    }
    return null;
  }

  function useStratagem(g, data, strat, unit, extra) {
    const block = stratagemBlock(g, data, strat, unit, extra);
    if (block) return block;
    const cost = strat.cp + (extra ? strat.extraCp || 0 : 0);
    changeCp(g, 'me', -cost, `${strat.name}${unit ? ` on ${unit.name}` : ''}`);
    g.used.push({ id: strat.id, unit: unit ? unit.uid : null, round: g.round, turn: g.turn, phase: g.phase });
    if (strat.id === 'insane-bravery') battleShock(g, unit, true);
    if (strat.id === 'rapid-ingress') arrive(unit);
    return null;
  }

  function arrive(unit) {
    delete unit.flags.reserves;
    unit.flags.move = 'ingress';
  }

  // Was this stratagem used on this unit in the current phase?
  const activeOn = (g, id, unit) =>
    g.used.some((u) => u.id === id && u.unit === unit.uid && u.round === g.round && u.turn === g.turn && u.phase === g.phase);

  // My core stratagems plus the ones from my chosen detachments, filtered to the current moment.
  function availableStratagems(g, data) {
    const faction = data.factions.find((f) => f.id === g.armies.me.faction);
    const detachment = faction.detachments
      .filter((d) => g.armies.me.detachments.includes(d.id))
      .flatMap((d) => d.stratagems.map((s) => ({ ...s, detachment: d.name })));
    const turn = g.turn === 'me' ? 'your-turn' : 'opponent-turn';
    return [...CORE_STRATAGEMS, ...detachment].filter(
      (s) => s.phases.includes(phaseId(g)) && (s.turn === 'either' || s.turn === turn),
    );
  }

  const needsBattleShock = (unit) => !Army.strength(unit).destroyed && (unit.shocked || Army.strength(unit).atHalf);

  function battleShock(g, unit, passed) {
    unit.shocked = !passed;
    unit.flags.tested = true;
    log(g, `${unit.name} ${passed ? 'passed' : 'FAILED'} battle-shock`);
  }

  const totalVp = (g, side) => g.vp[side].primary + g.vp[side].secondary;

  const number = (value, fallback, min = 0, max = 999) =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, Math.floor(value))) : fallback;
  const oneOf = (value, list, fallback) => (list.includes(value) ? value : fallback);
  const text = (value) => (typeof value === 'string' ? value.slice(0, 500) : '');
  const isId = (value) => typeof value === 'string' && /^[a-z0-9]+$/i.test(value);

  // Rebuild one saved unit on top of a fresh one, so only known, well-typed values survive.
  function restoreUnit(data, faction, saved) {
    if (!saved || !Army.findDatasheet(data, faction.id, saved.sheet)) return null;
    const unit = Army.createUnit(data, faction.id, saved.sheet);
    if (isId(saved.uid)) unit.uid = saved.uid;
    for (const name of Object.keys(unit.counts)) Army.setModelCount(data, unit, name, number(saved.counts?.[name], unit.counts[name]));
    for (const [model, items] of Object.entries(unit.loadout)) {
      for (const id of Object.keys(items)) items[id] = number(saved.loadout?.[model]?.[id], items[id]);
    }
    unit.models.forEach((m, i) => {
      m.w = number(saved.models?.[i]?.w, m.max, 0, m.max);
    });
    const enhancements = faction.detachments.flatMap((d) => d.enhancements);
    unit.enhancement = enhancements.some((e) => e.id === saved.enhancement) ? saved.enhancement : null;
    unit.warlord = saved.warlord === true;
    unit.startsInReserves = saved.startsInReserves === true;
    unit.shocked = saved.shocked === true;
    unit.notes = text(saved.notes);
    const flags = saved.flags || {};
    for (const key of ['reserves', 'shot', 'charged', 'fought', 'tested', 'reanimated']) if (flags[key] === true) unit.flags[key] = true;
    for (const key of ['advanceRoll', 'chargeRoll']) if (Number.isFinite(flags[key])) unit.flags[key] = number(flags[key], 0);
    if (['stationary', 'normal', 'advance', 'fallback', 'ingress'].includes(flags.move)) unit.flags.move = flags.move;
    unit.leaders = (saved.leaders || []).map((l) => restoreUnit(data, faction, l)).filter(Boolean);
    return unit;
  }

  // Turn a stored or imported game into a safe one. Returns null if it is not a saved game.
  function restore(data, saved) {
    if (!saved || saved.version !== 1 || !saved.armies?.me || !saved.armies?.them) return null;
    const g = newGame();
    const sides = ['me', 'them'];
    for (const side of sides) {
      const army = saved.armies[side];
      const faction = data.factions.find((f) => f.id === army.faction);
      if (!faction) return null;
      g.armies[side] = {
        faction: faction.id,
        detachments: faction.detachments.map((d) => d.id).filter((id) => (army.detachments || []).includes(id)),
        units: (army.units || []).map((u) => restoreUnit(data, faction, u)).filter(Boolean),
      };
      g.cp[side] = number(saved.cp?.[side], 0);
      for (const kind of ['primary', 'secondary']) g.vp[side][kind] = number(saved.vp?.[side]?.[kind], 0);
    }
    const rules = ARMY_RULES[g.armies.me.faction].choices.map((c) => c.id);
    g.battleSize = oneOf(saved.battleSize, [1000, 2000], 2000);
    g.started = saved.started === true;
    g.over = saved.over === true;
    g.round = number(saved.round, 1, 1, MAX_ROUNDS);
    g.first = oneOf(saved.first, sides, 'me');
    g.turn = oneOf(saved.turn, sides, 'me');
    g.phase = number(saved.phase, 0, 0, PHASES.length - 1);
    g.armyRule = oneOf(saved.armyRule, rules, null);
    g.armyRuleUsed = (saved.armyRuleUsed || []).filter((id) => rules.includes(id));
    g.armyRulePicked = text(saved.armyRulePicked);
    g.waaaghTurns = number(saved.waaaghTurns, 0, -1, 1);
    g.used = (saved.used || []).map((u) => ({
      id: text(u.id), unit: isId(u.unit) ? u.unit : null,
      round: number(u.round, 1), turn: oneOf(u.turn, sides, 'me'), phase: number(u.phase, 0),
    }));
    for (const [key, value] of Object.entries(saved.checks || {})) if (/^[a-z0-9-]+$/.test(key)) g.checks[key] = value === true;
    g.log = (saved.log || []).map(text).slice(0, 500);
    return g;
  }

  const api = {
    restore, arrive, activeOn,
    MAX_ROUNDS, newGame, newArmy, phaseId, log, changeCp, startBattle, nextPhase, setArmyRule,
    stratagemBlock, useStratagem, availableStratagems, needsBattleShock, battleShock, totalVp,
  };
  root.WHGame = api;
  if (node) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
