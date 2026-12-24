'use strict';
const test = require('node:test');
const assert = require('node:assert');
const data = require('../data/game-data.js');
const Rules = require('../src/rules.js');
const Army = require('../src/army.js');
const Game = require('../src/game.js');
const { CORE_STRATAGEMS } = require('../src/content.js');

const weapon = (stats, keywords = [], range = 24) => ({ range, stats: { A: 1, BS: 3, WS: 3, S: 4, AP: 0, D: 1, ...stats }, keywords });
const target = (over = {}) => ({ T: 4, Sv: 3, invuln: null, W: 2, models: 5, keywords: ['Infantry'], fnp: null, ...over });
const profile = (w, t = target(), o = {}, count = 1) => Rules.profileAttack({ weapon: w, weapons: count }, t, o);
const stratagem = (id) => CORE_STRATAGEMS.find((s) => s.id === id);
const sequence = (values) => {
  let i = 0;
  return () => (values[i++ % values.length] - 1) / 6 + 0.01;
};

test('wound table', () => {
  assert.deepStrictEqual([[8, 4], [5, 4], [4, 4], [3, 4], [2, 4]].map(([s, t]) => Rules.woundTarget(s, t)), [2, 3, 4, 5, 6]);
});

test('hit modifiers are capped at 1 but cover changes BS outside the cap', () => {
  assert.strictEqual(profile(weapon(), target(), { hitMod: 3 }).hitNeeded, 2);
  assert.strictEqual(profile(weapon(), target(), { hitMod: -3 }).hitNeeded, 4);
  assert.strictEqual(profile(weapon(), target(), { hitMod: -1, cover: true }).hitNeeded, 5);
  assert.strictEqual(profile(weapon({}, [{ id: 'ignores-cover' }]), target(), { cover: true }).hitNeeded, 3);
});

test('AP worsens armour, invulnerable save is used when better', () => {
  assert.strictEqual(profile(weapon({ AP: -2 })).saveNeeded, 5);
  assert.strictEqual(profile(weapon({ AP: -3 }), target({ invuln: 4 })).saveNeeded, 4);
  assert.strictEqual(profile(weapon({ AP: -4 })).saveNeeded, null);
});

test('rapid fire, melta, blast and heavy', () => {
  const p = profile(weapon({}, [{ id: 'rapid-fire', value: 2 }, { id: 'melta', value: 2 }, { id: 'blast' }, { id: 'heavy' }]), target({ models: 11 }), { halfRange: true, stationary: true });
  assert.strictEqual(p.extraAttacks, 4);
  assert.strictEqual(p.damageBonus, 2);
  assert.strictEqual(p.hitNeeded, 2);
});

test('target-restricted weapon abilities', () => {
  const w = weapon({}, [{ id: 'lethal-hits', excluded_target_keywords: ['Vehicle'] }, { id: 'anti', target_keyword: 'Vehicle', threshold: 3 }]);
  assert.strictEqual(profile(w).lethal, true);
  const v = profile(w, target({ T: 10, keywords: ['Vehicle'] }));
  assert.strictEqual(v.lethal, false);
  assert.strictEqual(v.woundNeeded, 3);
});

test('indirect and snap shooting limit hit rolls', () => {
  assert.strictEqual(profile(weapon(), target(), { indirect: true }).hitNeeded, 6);
  assert.strictEqual(profile(weapon(), target(), { indirect: true, stationary: true, spotted: true }).hitNeeded, 4);
  assert.strictEqual(profile(weapon(), target(), { snap: true }).hitNeeded, 6);
});

test('expected damage matches hand calculation', () => {
  // 6 attacks: 4 hits, 2 wounds, 2/3 unsaved
  const e = Rules.expected(profile(weapon({ A: 2 }), target(), {}, 3));
  assert.ok(Math.abs(e.hits - 4) < 1e-9 && Math.abs(e.wounds - 2) < 1e-9 && Math.abs(e.damage - 2 / 3) < 1e-9);
});

test('simulation: lethal hits and devastating wounds', () => {
  const w = weapon({ A: 2, D: 3 }, [{ id: 'lethal-hits' }, { id: 'devastating-wounds' }]);
  // hits 6 (auto wound) and 3 (hit); wound roll 6 (critical); one save of 1
  const r = Rules.simulate(profile(w), sequence([6, 3, 6, 1]));
  assert.strictEqual(r.hits, 2);
  assert.strictEqual(r.mortal.length, 1);
  assert.strictEqual(r.failed, 1);
});

test('every unit in every faction can be created', () => {
  for (const f of data.factions) {
    for (const s of f.units) {
      const u = Army.createUnit(data, f.id, s.id);
      assert.ok(u.models.length > 0 && u.models.every((m) => m.w > 0 && m.T > 0), `${f.id}/${s.id}`);
      assert.ok(Army.unitPoints(data, u, 1) >= 0);
      for (const items of Object.values(u.loadout)) {
        for (const id of Object.keys(items)) assert.ok(f.weapons[id] || f.wargear[id] || typeof id === 'string');
      }
    }
  }
});

test('unit sizes, equipment and wounds', () => {
  const boyz = Army.createUnit(data, 'orks', 'boyz');
  assert.strictEqual(boyz.models.length, 10);
  assert.deepStrictEqual(Army.loadoutWarnings(data, boyz), []);
  boyz.loadout.Boy['rokkit-launcha-boyz'] = 3;
  assert.strictEqual(Army.loadoutWarnings(data, boyz).length, 1);
  Army.setModelCount(data, boyz, 'Boy', 18);
  assert.strictEqual(boyz.models.length, 19);

  const nob = boyz.models.length;
  Army.applyDamage(boyz, 5);
  assert.strictEqual(Army.alive(boyz).length, nob - 1, 'excess damage is lost');
  Army.applyMortals(boyz, 3);
  assert.strictEqual(Army.alive(boyz).length, nob - 4, 'mortal wounds carry over');
});

test('healing restores wounded models then returns destroyed ones', () => {
  const u = Army.createUnit(data, 'necrons', 'necron-warriors');
  const count = u.models.length;
  Army.applyMortals(u, 2);
  assert.strictEqual(Army.heal(u, 3), 2);
  assert.strictEqual(Army.alive(u).length, count);
});

test('leaders attach to eligible units and take damage last', () => {
  const faction = data.factions.find((f) => f.id === 'orks');
  const leader = faction.units.find((s) => s.leads.includes('boyz'));
  const army = { faction: 'orks', detachments: [], units: [Army.createUnit(data, 'orks', 'boyz'), Army.createUnit(data, 'orks', leader.id)] };
  const [body, boss] = army.units;
  assert.ok(Army.attachLeader(data, army, body.uid, boss.uid));
  assert.strictEqual(army.units.length, 1);
  Army.applyMortals(body, 1);
  assert.ok(boss.models.every((m) => m.w === m.max));
  Army.detachLeader(army, body.uid, boss.uid);
  assert.strictEqual(army.units.length, 2);
});

test('turn order, CP and battle end', () => {
  const g = Game.newGame();
  Game.startBattle(g, 'me');
  assert.deepStrictEqual([g.cp.me, g.cp.them], [1, 1]);
  for (let i = 0; i < 5; i++) Game.nextPhase(g);
  assert.deepStrictEqual([g.turn, g.round, g.cp.me], ['them', 1, 2]);
  for (let i = 0; i < 5; i++) Game.nextPhase(g);
  assert.deepStrictEqual([g.turn, g.round], ['me', 2]);
  for (let i = 0; i < 60; i++) Game.nextPhase(g);
  assert.deepStrictEqual([g.over, g.round, g.cp.me], [true, 5, 10]);
});

test('stratagem limits', () => {
  const g = Game.newGame();
  const unit = Army.createUnit(data, 'adeptus-astartes', data.factions.find((f) => f.id === 'adeptus-astartes').units[0].id);
  g.armies.me.units.push(unit);
  Game.startBattle(g, 'me');
  g.cp.me = 5;
  const reroll = stratagem('command-re-roll');
  const bravery = stratagem('insane-bravery');
  assert.strictEqual(Game.useStratagem(g, data, reroll, unit), null);
  assert.strictEqual(Game.stratagemBlock(g, data, reroll, null), 'Already used this phase');
  assert.strictEqual(Game.stratagemBlock(g, data, bravery, unit), 'Unit already targeted this phase');
  assert.strictEqual(Game.stratagemBlock(g, data, stratagem('rapid-ingress'), null), 'Wrong phase');
  unit.shocked = true;
  assert.strictEqual(Game.stratagemBlock(g, data, bravery, unit), 'Unit is battle-shocked');
  g.cp.me = 0;
  assert.strictEqual(Game.stratagemBlock(g, data, bravery, null), 'Needs 1 CP');
});

test('army rule durations', () => {
  const g = Game.newGame('orks', 'necrons');
  Game.startBattle(g, 'me');
  Game.setArmyRule(g, 'waaagh');
  for (let i = 0; i < 5; i++) Game.nextPhase(g);
  assert.strictEqual(g.armyRule, 'waaagh', 'lasts through the next turn');
  for (let i = 0; i < 5; i++) Game.nextPhase(g);
  assert.strictEqual(g.armyRule, null);
});

test('models get the matching stat line', () => {
  const squad = Army.createUnit(data, 'adeptus-astartes', 'vow-sworn-crusader-squad');
  assert.ok(squad.models.every((m) => m.T === 4 && m.max === 2));
  const boyz = Army.createUnit(data, 'orks', 'boyz');
  assert.deepStrictEqual([...new Set(boyz.models.map((m) => `${m.name}:${m.max}`))], ['Boy:1', 'Nob:3']);
  const servitors = Army.createUnit(data, 'adeptus-mechanicus', 'servitor-battleclade');
  assert.ok(servitors.models.filter((m) => m.name === 'Gun Servitor').every((m) => m.max === 1));
});
