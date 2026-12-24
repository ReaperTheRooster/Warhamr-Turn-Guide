// Shared UI helpers: state, persistence, undo, rendering and event dispatch.
(function (root) {
  'use strict';

  const STORE = 'wh-turn-guide';
  const data = root.WH_DATA;
  const Game = root.WHGame;
  const Army = root.WHArmy;

  const UI = {
    data, views: {}, actions: {}, history: [],
    state: null,
    // Screen-only choices; not part of the saved game.
    screen: { view: 'battle', armySide: 'me', search: '', searchFaction: '', sheet: null, open: {}, calc: {}, result: null, message: '' },
  };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  UI.esc = esc;

  UI.faction = (id) => data.factions.find((f) => f.id === id);
  UI.unitByUid = (side, id) => UI.state.armies[side].units.find((u) => u.uid === id);
  UI.sheet = (unit) => Army.findDatasheet(data, unit.faction, unit.sheet);
  UI.itemName = (factionId, id) => {
    const f = UI.faction(factionId);
    return (f.weapons[id] && f.weapons[id].name) || f.wargear[id] || id.replace(/-/g, ' ');
  };

  UI.load = () => {
    try {
      const stored = localStorage.getItem(STORE);
      if (!stored) return Game.newGame();
      const game = Game.restore(data, JSON.parse(stored));
      if (game) return game;
    } catch (e) {
      // Unreadable storage is reported below.
    }
    UI.screen.message = 'The saved game could not be read, so a new one was started.';
    return Game.newGame();
  };

  UI.save = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify(UI.state));
    } catch (e) {
      UI.screen.message = 'This browser is not saving the game. Use Log & Save → Export before closing.';
    }
  };

  // Apply a change to the game so that it can be undone.
  UI.change = (fn) => {
    const before = JSON.stringify(UI.state);
    fn(UI.state);
    if (JSON.stringify(UI.state) !== before) {
      UI.history.push(before);
      if (UI.history.length > 60) UI.history.shift();
      UI.save();
    }
  };

  UI.options = (list, selected) =>
    list.map(([value, label]) => `<option value="${esc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(label)}</option>`).join('');

  UI.button = (label, act, attrs = {}, cls = '') =>
    `<button type="button" class="${cls}" data-act="${act}" ${Object.entries(attrs)
      .map(([k, v]) => `data-${k}="${esc(v)}"`)
      .join(' ')}>${label}</button>`;

  UI.render = () => {
    const app = document.getElementById('app');
    const focus = document.activeElement && document.activeElement.id;
    const caret = focus && document.activeElement.selectionStart;
    const scroll = window.scrollY;
    const tabs = [['battle', 'Turn Guide'], ['calc', 'Calculator'], ['army', 'Armies'], ['search', 'Unit Search'], ['log', 'Log & Save']];
    const mine = UI.state.armies.me.faction;
    document.body.dataset.faction = mine; // sets the colour theme
    app.innerHTML =
      `<header class="brand">${root.WHArt.emblem(mine)}<h1>Warhamr Turn Guide</h1></header>
      <nav>${tabs.map(([id, label]) => UI.button(label, 'view', { view: id }, UI.screen.view === id ? 'tab on' : 'tab')).join('')}</nav>` +
      (UI.screen.message ? `<p class="message">${esc(UI.screen.message)}</p>` : '') +
      `<main>${UI.views[UI.screen.view]()}</main>`;
    window.scrollTo(0, scroll);
    if (focus) {
      const el = document.getElementById(focus);
      if (el) {
        el.focus();
        if (caret != null && el.setSelectionRange && el.type !== 'number') el.setSelectionRange(caret, caret);
      }
    }
  };

  UI.actions.view = (d) => {
    UI.screen.view = d.view;
  };
  UI.actions.undo = () => {
    const prev = UI.history.pop();
    if (!prev) return;
    UI.state = JSON.parse(prev);
    UI.save();
  };
  // Remember whether a <details> block is open; the click itself toggles it before the redraw.
  UI.actions.details = (d, el) => {
    UI.screen.open[d.key] = !el.parentElement.open;
  };
  UI.actions.toggle = (d) => {
    UI.screen.open[d.key] = !UI.screen.open[d.key];
  };

  const dispatch = (event, type) => {
    const el = event.target.closest(`[data-${type}]`);
    if (!el) return;
    const action = UI.actions[el.getAttribute(`data-${type}`)];
    if (!action) return;
    UI.screen.message = '';
    action(el.dataset, el);
    // A field's change event fires as the next button is pressed. Redraw after that click lands,
    // otherwise the button is replaced under the pointer and the click is lost.
    // Only typed fields: a dropdown's pointerup can be swallowed by its own popup.
    if (type === 'change' && pointerDown && el.matches('input[type=number], input:not([type])')) pendingRender = true;
    else UI.render();
  };

  let pointerDown = false;
  let pendingRender = false;
  const release = () => {
    pointerDown = false;
    setTimeout(() => {
      if (!pendingRender) return;
      pendingRender = false;
      UI.render();
    }, 0);
  };

  UI.start = () => {
    UI.state = UI.load();
    document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
    document.addEventListener('click', (e) => dispatch(e, 'act'));
    document.addEventListener('change', (e) => dispatch(e, 'change'));
    document.addEventListener('input', (e) => dispatch(e, 'input'));
    UI.render();
  };

  root.WHUI = UI;
})(window);
