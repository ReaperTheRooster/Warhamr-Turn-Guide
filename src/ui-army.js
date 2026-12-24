// Army builder: faction, detachments, units, equipment, leaders and enhancements.
(function (root) {
  'use strict';

  const UI = root.WHUI;
  const Army = root.WHArmy;
  const { esc, button } = UI;

  const BATTLE_SIZES = { 1000: { name: 'Incursion', dp: 2 }, 2000: { name: 'Strike Force', dp: 3 } };

  function equipmentEditor(side, unit, parent) {
    const sheet = UI.sheet(unit);
    const ids = { side, unit: unit.uid, parent: parent || unit.uid };
    const attrs = Object.entries(ids).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
    return sheet.models
      .map((m, i) => {
        const items = unit.loadout[m.name];
        const count =
          m.min === m.max
            ? `× ${unit.counts[m.name]}`
            : `<input id="c-${unit.uid}-${i}" type="number" min="${m.min}" max="${m.max}" value="${unit.counts[m.name]}" data-change="modelCount" data-model="${esc(m.name)}" ${attrs}> (${m.min}-${m.max})`;
        return `<fieldset><legend>${esc(m.name)} ${count}</legend>${Object.keys(items)
          .map((id, j) => `<label class="gear"><span>${esc(UI.itemName(unit.faction, id))}</span>
            <input id="e-${unit.uid}-${i}-${j}" type="number" min="0" value="${items[id]}" data-change="equip" data-model="${esc(m.name)}" data-item="${esc(id)}" ${attrs}></label>`)
          .join('')}</fieldset>`;
      })
      .join('');
  }

  function unitEditor(side, unit) {
    const army = UI.state.armies[side];
    const sheet = UI.sheet(unit);
    const key = `edit-${unit.uid}`;
    const open = UI.screen.open[key];
    const faction = UI.faction(army.faction);
    const enhancements = faction.detachments
      .filter((d) => army.detachments.includes(d.id))
      .flatMap((d) => d.enhancements);
    const enhancementSelect = (u, parent) => {
      const s = UI.sheet(u);
      if (!s.keywords.includes('Character') || !enhancements.length) return '';
      return `<label>Enhancement <select id="en-${u.uid}" data-change="enhancement" data-side="${side}" data-unit="${u.uid}" data-parent="${parent}">
        ${UI.options([['', 'None'], ...enhancements.map((e) => [e.id, `${e.name} (${e.cost} pts)${e.keywords.length ? ` – ${e.keywords.join('/')}` : ''}`])], u.enhancement || '')}</select></label>`;
    };
    const bodyguards = army.units.filter((u) => u !== unit && sheet.leads.includes(u.sheet));
    const warnings = [unit, ...unit.leaders].flatMap((u) => Army.loadoutWarnings(UI.data, u).map((w) => `${u.name} – ${w}`));
    const total = [unit, ...unit.leaders].reduce((n, u) => n + Army.unitPoints(UI.data, u, 1), 0);
    const names = [unit.name, ...unit.leaders.map((l) => l.name)].join(' + ');
    return `<article class="card">
      <header>${root.WHArt.emblem(unit.faction)}${button(`${open ? '▾' : '▸'} ${esc(names)}`, 'toggle', { key }, 'link')}
        <span class="muted">${Army.allModels(unit).length} models · from ${total} pts</span></header>
      ${warnings.map((w) => `<p class="warn">${esc(w)}</p>`).join('')}
      ${open ? `${equipmentEditor(side, unit)}
        <div class="row">${enhancementSelect(unit, unit.uid)}
          <label><input type="checkbox" data-change="warlord" data-side="${side}" data-unit="${unit.uid}"${unit.warlord ? ' checked' : ''}> Warlord</label>
          <label><input type="checkbox" data-change="reserves" data-side="${side}" data-unit="${unit.uid}"${unit.startsInReserves ? ' checked' : ''}> Starts in reserves</label>
          ${bodyguards.length && !unit.leaders.length ? `<label>Lead a unit <select id="at-${unit.uid}" data-change="attach" data-side="${side}" data-unit="${unit.uid}">
            ${UI.options([['', 'Not attached'], ...bodyguards.map((u) => [u.uid, u.name])], '')}</select></label>` : ''}
          ${button('Remove unit', 'removeUnit', { side, unit: unit.uid }, 'danger')}
        </div>
        ${unit.leaders.map((l) => `<div class="leader"><h4>Attached: ${esc(l.name)}</h4>${equipmentEditor(side, l, unit.uid)}
          <div class="row">${enhancementSelect(l, unit.uid)} ${button('Detach', 'detach', { side, unit: unit.uid, leader: l.uid })}</div></div>`).join('')}` : ''}
    </article>`;
  }

  UI.views.army = () => {
    const side = UI.screen.armySide;
    const army = UI.state.armies[side];
    const faction = UI.faction(army.faction);
    const size = UI.state.battleSize;
    const points = Army.armyPoints(UI.data, army);
    const dp = faction.detachments.filter((d) => army.detachments.includes(d.id)).reduce((n, d) => n + d.dp, 0);
    return `<div class="row">
        ${button('My army', 'armySide', { side: 'me' }, side === 'me' ? 'on' : '')}
        ${button('Opponent', 'armySide', { side: 'them' }, side === 'them' ? 'on' : '')}
        <label>Faction <select id="faction" data-change="faction">${UI.options(UI.data.factions.map((f) => [f.id, f.name]), army.faction)}</select></label>
        <label>Battle size <select id="size" data-change="size">${UI.options(Object.entries(BATTLE_SIZES).map(([p, s]) => [p, `${s.name} (${p})`]), size)}</select></label>
      </div>
      <p class="totals"><b class="${points > size ? 'warn' : ''}">${points} / ${size} pts</b> · <b class="${dp > BATTLE_SIZES[size].dp ? 'warn' : ''}">${dp} / ${BATTLE_SIZES[size].dp} detachment points</b></p>
      <details ${UI.screen.open[`det-${side}`] ?? !army.detachments.length ? 'open' : ''}><summary data-act="details" data-key="det-${side}">Detachments (${army.detachments.length} chosen)</summary>
        <div class="grid">${faction.detachments.map((d) => `<label class="card"><span><input type="checkbox" data-change="detachment" data-id="${d.id}"${army.detachments.includes(d.id) ? ' checked' : ''}> <b>${esc(d.name)}</b> · ${d.dp} DP</span>
          <small>${d.rules.map(esc).join(', ')}</small></label>`).join('')}</div></details>
      <div class="row"><select id="addSheet">${UI.options(faction.units.map((u) => [u.id, u.name]), UI.screen.addSheet)}</select>
        ${button('Add unit', 'addSelected', {}, 'primary')}</div>
      ${army.units.map((u) => unitEditor(side, u)).join('') || '<p class="muted">No units yet. Add units above or from Unit Search.</p>'}`;
  };

  UI.actions.armySide = (d) => {
    UI.screen.armySide = d.side;
  };
  UI.actions.size = (d, el) =>
    UI.change((g) => {
      g.battleSize = Number(el.value);
    });
  UI.actions.faction = (d, el) => {
    const side = UI.screen.armySide;
    if (UI.state.armies[side].units.length && !window.confirm('Changing faction removes all units in this army. Continue?')) return;
    UI.change((g) => {
      g.armies[side] = root.WHGame.newArmy(el.value);
      if (side === 'me') Object.assign(g, { armyRule: null, armyRuleUsed: [] });
    });
  };
  UI.actions.detachment = (d, el) => {
    UI.screen.open[`det-${UI.screen.armySide}`] = true;
    UI.change((g) => {
      const army = g.armies[UI.screen.armySide];
      army.detachments = army.detachments.filter((x) => x !== d.id);
      if (el.checked) army.detachments.push(d.id);
    });
  };
  UI.actions.addSelected = () => {
    const sheet = document.getElementById('addSheet').value;
    UI.screen.addSheet = sheet;
    const side = UI.screen.armySide;
    UI.actions.addUnit({ side, faction: UI.state.armies[side].faction, sheet });
  };

  // Find a unit, or a leader attached inside it.
  const edit = (d, fn) =>
    UI.change((g) => {
      const army = g.armies[d.side];
      const parent = army.units.find((u) => u.uid === (d.parent || d.unit));
      if (!parent) return;
      const unit = parent.uid === d.unit ? parent : parent.leaders.find((l) => l.uid === d.unit);
      if (unit) fn(unit, army);
    });

  UI.actions.modelCount = (d, el) => edit(d, (unit) => Army.setModelCount(UI.data, unit, d.model, Number(el.value)));
  UI.actions.equip = (d, el) =>
    edit(d, (unit) => {
      unit.loadout[d.model][d.item] = Math.max(0, Math.floor(Number(el.value) || 0));
    });
  UI.actions.enhancement = (d, el) =>
    edit(d, (unit) => {
      unit.enhancement = el.value || null;
    });
  UI.actions.warlord = (d, el) =>
    edit(d, (unit, army) => {
      for (const u of army.units.flatMap((x) => [x, ...x.leaders])) u.warlord = false;
      unit.warlord = el.checked;
    });
  UI.actions.reserves = (d, el) =>
    edit(d, (unit) => {
      unit.startsInReserves = el.checked;
    });
  UI.actions.attach = (d, el) => {
    if (!el.value) return;
    UI.change((g) => Army.attachLeader(UI.data, g.armies[d.side], el.value, d.unit));
    UI.screen.open[`edit-${el.value}`] = true;
  };
  UI.actions.detach = (d) => UI.change((g) => Army.detachLeader(g.armies[d.side], d.unit, d.leader));
  UI.actions.removeUnit = (d) =>
    UI.change((g) => {
      g.armies[d.side].units = g.armies[d.side].units.filter((u) => u.uid !== d.unit);
    });
})(window);
