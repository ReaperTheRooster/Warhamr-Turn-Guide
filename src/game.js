// Game state: rounds, turns, phases, CP, VP, stratagems and unit status.
(function (root) {
  'use strict';

  const node = typeof module !== 'undefined';
  const { PHASES, CORE_STRATAGEMS } = node ? require('./content.js') : root.WHContent;
  const Army = node ? require('./army.js') : root.WHArmy;

  const MAX_ROUNDS = 5;

  const newArmy = (faction) => ({ faction, detachments: [], units: [] });

  function newGame(mine = 'adeptus-astartes', theirs = 'orks') {
    return {
      version: 1,
      armies: { me: newArmy(mine), them: newArmy(theirs) },
      started: false, over: false,
      round: 1, first: 'me', turn: 'me', phase: 0,
      cp: { me: 0, them: 0 },
      vp: { me: { primary: 0, secondary: 0 }, them: { primary: 0, secondary: 0 } },
      armyRule: null, armyRuleUsed: [],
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

  function setArmyRule(g, choice) {
    if (choice === g.armyRule) {
      g.armyRule = null;
      return;
    }
    g.armyRule = choice;
    if (!choice) return;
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
    if (unit) {
      if (unit.shocked) return 'Unit is battle-shocked';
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
    return null;
  }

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

  const api = {
    MAX_ROUNDS, newGame, newArmy, phaseId, log, changeCp, startBattle, nextPhase, setArmyRule,
    stratagemBlock, useStratagem, availableStratagems, needsBattleShock, battleShock, totalVp,
  };
  root.WHGame = api;
  if (node) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
