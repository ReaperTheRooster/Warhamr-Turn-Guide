'use strict';
// End-to-end tests of the real interface. Set SHOTS=<folder> to save screenshots.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const browser = require('./browser.js');

const url = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const FACTIONS = ['orks', 'necrons', 'adeptus-mechanicus', 'adeptus-astartes'];

test('interface', { skip: !browser.executable && 'No Edge or Chrome found (set BROWSER)', timeout: 600000 }, async (t) => {
  const page = await browser.open(url);
  t.after(() => page.close());

  const state = (expression) => page.js(`(() => { const s = WHUI.state; return ${expression}; })()`);
  const shot = async (name) => process.env.SHOTS && page.screenshot(path.join(process.env.SHOTS, `${name}.png`));
  const addUnit = async (side, sheet) => {
    await page.click('nav button', 'Armies');
    await page.click(`[data-act=armySide][data-side=${side}]`);
    await page.set('#addSheet', sheet);
    await page.click('[data-act=addSelected]');
  };
  const noErrors = () => assert.deepStrictEqual(page.errors, []);

  await t.test('artwork loads', async () => {
    const broken = await page.js(`Promise.all(['banner', ...${JSON.stringify(FACTIONS)}.map((f) => 'emblem-' + f)].map((n) =>
      new Promise((done) => { const i = new Image(); i.onload = () => done(null); i.onerror = () => done(n); i.src = 'assets/' + n + '.svg'; })))
      .then((r) => r.filter(Boolean))`);
    assert.deepStrictEqual(broken, []);
    await shot('start');
  });

  await t.test('every datasheet renders in search', async () => {
    const failures = await page.js(`(() => {
      const bad = [];
      WHUI.screen.view = 'search';
      for (const f of WH_DATA.factions) for (const u of f.units) {
        WHUI.screen.sheet = { faction: f.id, sheet: u.id };
        try { WHUI.render(); } catch (e) { bad.push(u.id + ': ' + e.message); }
        if (document.querySelector('.sheet h2').textContent.trim() !== u.name) bad.push(u.id + ': not shown');
      }
      WHUI.screen.view = 'battle';
      WHUI.render();
      return bad;
    })()`);
    assert.deepStrictEqual(failures, []);
  });

  await t.test('search ignores accents and apostrophes', async () => {
    await page.click('nav button', 'Unit Search');
    await page.set('#search', 'phaerons', 'input');
    await page.set('#search', 'necron warr', 'input');
    await page.click('.item', 'Necron Warriors');
    assert.match(await page.text(), /Reanimation Protocols/);
    await shot('search');
  });

  await t.test('two detachments can be ticked without the list closing', async () => {
    await page.click('nav button', 'Armies');
    await page.click('[data-change=detachment]:nth-of-type(1)');
    const second = await state(`WHUI.faction(s.armies.me.faction).detachments[1].id`);
    await page.click(`[data-change=detachment][data-id="${second}"]`);
    assert.strictEqual(await state('s.armies.me.detachments.length'), 2);
    assert.ok(await page.js('document.querySelector("details").open'));
  });

  await t.test('build armies: equipment, leader, reserves, battle size', async () => {
    await addUnit('me', 'intercessor-squad');
    await addUnit('me', 'captain');
    await addUnit('me', 'terminator-squad');
    await addUnit('them', 'boyz');
    await page.click('[data-act=armySide][data-side=me]');
    await page.click('button.link', 'Terminator Squad');
    await page.click('[data-change=reserves]');
    await page.click('button.link', 'Terminator Squad');
    await page.click('button.link', 'Captain');
    const squad = await state(`s.armies.me.units.find((u) => u.sheet === 'intercessor-squad').uid`);
    await page.set('[data-change=attach]', squad);
    await page.set('#size', '1000');
    assert.deepStrictEqual(await state('[s.armies.me.units.length, s.battleSize, s.armies.me.units[0].leaders.length]'), [2, 1000, 1]);
    assert.match(await page.text(), /Attached: Captain/);
    await shot('armies');
  });

  await t.test('a full turn: move, shoot, charge, fight, opponent turn', async () => {
    await page.click('nav button', 'Turn Guide');
    await page.click('[data-act=start][data-first=me]');
    assert.match(await page.text(), /My Command phase/);
    await page.click('[data-act=armyRule][data-id=devastator]');
    await page.click('[data-act=next]');
    await page.click('[data-act=move][data-move=advance]');
    const roll = await state('s.armies.me.units[0].flags.advanceRoll');
    for (let i = 0; i < 4; i++) await page.click('[data-act=move][data-move=advance]');
    assert.strictEqual(await state('s.armies.me.units[0].flags.advanceRoll'), roll, 'no free advance re-rolls');
    await page.click('[data-act=move][data-move=stationary]');
    await page.click('[data-act=next]');
    await shot('shooting');
    await page.click('[data-act=attack]');
    assert.match(await page.text(), /hit on/i);
    assert.doesNotMatch(await page.js('document.querySelector("#c-weapon").selectedOptions[0].text'), /pistol/i, 'main weapon is the default');
    await page.set('#c-count', '5');
    await page.click('[data-act=roll]');
    assert.match(await page.text(), /save rolls/, 'one click rolls straight after editing a field');
    await page.click('[data-act=applyResult]');
    assert.match(await page.text(), /Applied to the target/);
    await shot('calculator');
    await page.click('nav button', 'Turn Guide');
    await page.click('[data-act=next]');
    await page.click('[data-act=chargeRoll]');
    await page.click('[data-act=flag][data-flag=charged]');
    await page.click('[data-act=next]');
    await page.click('[data-act=attack][data-melee]');
    assert.match(await page.text(), /hit on/i);
    await page.click('nav button', 'Turn Guide');
    await page.click('[data-act=next]');
    assert.match(await page.text(), /Opponent's Command phase/);
    assert.match(await page.text(), /Intercessor Squad/, 'my units stay visible');
    noErrors();
  });

  await t.test('unit card: wounds, damage, mortal wounds, undo', async () => {
    await page.click('.unit button.link', 'Intercessor Squad');
    const wounds = () => state('s.armies.me.units[0].models.reduce((n, m) => n + m.w, 0)');
    const full = await wounds();
    await page.click('[data-act=wound][data-n="-1"]');
    assert.strictEqual(await wounds(), full - 1);
    await page.click('[data-act=undo]');
    assert.strictEqual(await wounds(), full);
    await page.click('[data-act=damage]');
    await page.click('[data-act=mortals]');
    assert.strictEqual(await wounds(), full - 2);
    await page.click('[data-act=cp][data-side=me][data-n="1"]');
    await page.click('[data-act=vp][data-kind=primary][data-side=me][data-n="1"]');
    await shot('unit-card');
    await page.click('.unit button.link', 'Intercessor Squad');
  });

  await t.test('Rapid Ingress brings the reserve unit on in their Movement phase', async () => {
    // From their Command phase in round 1 to their Movement phase in round 2.
    for (let i = 0; i < 11; i++) await page.click('[data-act=next]');
    assert.deepStrictEqual(await state('[s.round, s.turn, s.phase]'), [2, 'them', 1]);
    const uid = await state(`s.armies.me.units.find((u) => u.sheet === 'terminator-squad').uid`);
    await page.set('#t-rapid-ingress', uid);
    await page.click('[data-act=stratagem][data-id=rapid-ingress]');
    assert.strictEqual(await state(`!!s.armies.me.units.find((u) => u.uid === '${uid}').flags.reserves`), false);
  });

  await t.test('Fire Overwatch opens the calculator with snap shooting', async () => {
    await page.click('[data-act=next]');
    await page.click('[data-act=next]');
    await page.click('[data-act=next]');
    await page.click('[data-act=next]');
    for (let i = 0; i < 6; i++) await page.click('[data-act=next]');
    assert.deepStrictEqual(await state('[s.turn, s.phase]'), ['them', 1]);
    const uid = await state('s.armies.me.units[0].uid');
    await page.set('#t-fire-overwatch', uid);
    await page.click('[data-act=stratagem][data-id=fire-overwatch]');
    assert.match(await page.text(), /only unmodified 6s hit/);
    noErrors();
  });

  await t.test('the game survives a reload, and the battle ends after round 5', async () => {
    const before = await state('JSON.stringify(s)');
    await page.load();
    assert.strictEqual(await state('JSON.stringify(s)'), before);
    for (let i = 0; i < 60 && !(await state('s.over')); i++) await page.click('[data-act=next]');
    assert.deepStrictEqual(await state('[s.over, s.round]'), [true, 5]);
    assert.match(await page.text(), /Battle over/);
  });

  await t.test('export file imports again; a broken file is refused', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-import-'));
    const good = path.join(folder, 'good.json');
    const bad = path.join(folder, 'bad.json');
    fs.writeFileSync(good, await state('JSON.stringify(s)'));
    fs.writeFileSync(bad, '{"version":1,"armies":{}}');
    await page.click('nav button', 'Log & Save');
    await page.upload('[data-change=import]', bad);
    assert.match(await page.text(), /Could not import/);
    await page.upload('[data-change=import]', good);
    assert.match(await page.text(), /Battle imported/);
    await page.click('[data-act=rematch]');
    assert.deepStrictEqual(await state('[s.started, s.armies.me.units.length > 0]'), [false, true]);
    noErrors();
  });

  await t.test('damaged browser storage starts a new game instead of crashing', async () => {
    await page.js(`localStorage.setItem('wh-turn-guide', '{"version":1')`);
    await page.load();
    assert.match(await page.text(), /could not be read/);
  });

  for (const faction of FACTIONS) {
    await t.test(`${faction}: every unit fights a whole battle and fires every weapon`, async () => {
      page.errors.length = 0;
      const problems = await page.js(`(() => {
        const bad = [];
        const UI = WHUI;
        const faction = WH_DATA.factions.find((f) => f.id === '${faction}');
        UI.state = WHGame.newGame(faction.id, faction.id);
        UI.history = [];
        for (const side of ['me', 'them']) UI.state.armies[side].units = faction.units.map((u) => WHArmy.createUnit(WH_DATA, faction.id, u.id));
        UI.state.armies.me.detachments = faction.detachments.map((d) => d.id);
        const attempt = (label, fn) => { try { fn(); } catch (e) { bad.push(label + ': ' + e.message); } };
        const visit = (view) => attempt(view, () => { UI.screen.view = view; UI.render(); });
        const units = UI.state.armies.me.units;
        for (const u of units) { UI.screen.open['unit-' + u.uid] = true; UI.screen.open['edit-' + u.uid] = true; }
        visit('army');
        WHGame.startBattle(UI.state, 'me');
        for (let step = 0; step < 50; step++) { visit('battle'); WHGame.nextPhase(UI.state); }
        UI.state.over = false;
        // Every weapon of every unit, ranged and melee, through the calculator controls.
        for (const u of units) {
          for (const melee of [false, true]) {
            UI.screen.calc = { side: 'me', unit: u.uid, melee };
            visit('calc');
            const select = document.querySelector('#c-weapon');
            if (!select) continue;
            for (const key of [...select.options].map((o) => o.value)) {
              UI.screen.calc.weapon = key;
              visit('calc');
              attempt(u.name + ' roll', () => UI.actions.roll());
            }
          }
        }
        return bad.slice(0, 10);
      })()`);
      assert.deepStrictEqual(problems, []);
      noErrors();
    });
  }

  await t.test('no sideways scrolling on a phone, on any screen', async () => {
    await page.js('localStorage.clear()');
    await page.load();
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await addUnit('me', 'intercessor-squad');
    await addUnit('them', 'boyz');
    await page.click('button.link', 'Boyz');
    const wide = [];
    const measure = async (name) => {
      const width = await page.js('document.documentElement.scrollWidth');
      if (width > 390) wide.push(`${name}: ${width}px`);
      await shot(`phone-${name}`);
      await page.js('scrollTo(0, 0)');
    };
    await measure('armies');
    await page.click('nav button', 'Turn Guide');
    await measure('start');
    await page.click('[data-act=start][data-first=me]');
    await page.click('.unit button.link', 'Intercessor Squad');
    await measure('battle');
    for (const [label, name] of [['Calculator', 'calculator'], ['Unit Search', 'search'], ['Log & Save', 'log']]) {
      await page.click('nav button', label);
      await measure(name);
    }
    assert.deepStrictEqual(wide, []);
    noErrors();
  });
});
