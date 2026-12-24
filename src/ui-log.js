// Battle log, export, import and reset.
(function (root) {
  'use strict';

  const UI = root.WHUI;
  const Army = root.WHArmy;
  const Game = root.WHGame;
  const { esc, button } = UI;

  UI.views.log = () => `<section class="card"><h2>Save and share</h2>
      <p>The game saves itself in this browser. Export to keep a copy or move it to another device.</p>
      <div class="row">${button('Export to file', 'export')} <label>Import <input type="file" accept=".json" data-change="import"></label>
        ${button('New battle (keep armies)', 'rematch')} ${button('Clear everything', 'reset', {}, 'danger')}</div></section>
    <section class="card"><h2>Battle log</h2>${UI.state.log.map((l) => `<p class="log">${esc(l)}</p>`).join('') || '<p class="muted">Nothing yet.</p>'}</section>
    <p class="muted">Unit data ${esc(UI.data.edition)} edition, dataslate ${esc(UI.data.dataslate)}, from <a href="${esc(UI.data.source)}">40kdc-data</a> (CC BY 4.0). Unofficial fan tool; not affiliated with Games Workshop. Check your codex and the official app for final wording.</p>`;

  UI.actions.export = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(UI.state, null, 2)], { type: 'application/json' }));
    link.download = `battle-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  UI.actions.import = (d, el) => {
    const file = el.files[0];
    if (!file) return;
    file.text().then((content) => {
      try {
        const game = Game.restore(UI.data, JSON.parse(content));
        if (!game) throw new Error('not a saved battle');
        UI.change(() => {
          UI.state = game;
        });
        UI.screen.message = 'Battle imported.';
      } catch (e) {
        UI.screen.message = `Could not import that file (${e.message}).`;
      }
      UI.render();
    });
  };
  UI.actions.rematch = () => {
    if (!window.confirm('Start a new battle with the same armies? Wounds, CP and VP are reset.')) return;
    UI.change((g) => {
      const fresh = Game.newGame(g.armies.me.faction, g.armies.them.faction);
      fresh.armies = g.armies;
      for (const u of [...fresh.armies.me.units, ...fresh.armies.them.units]) {
        u.flags = {};
        u.shocked = false;
        for (const m of Army.allModels(u)) m.w = m.max;
      }
      fresh.battleSize = g.battleSize;
      UI.state = fresh;
    });
  };
  UI.actions.reset = () => {
    if (!window.confirm('Delete both armies and the current battle?')) return;
    UI.state = Game.newGame();
    UI.history = [];
    UI.save();
  };
})(window);
