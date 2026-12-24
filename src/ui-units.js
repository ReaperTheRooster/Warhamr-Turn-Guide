// Unit cards with wound tracking, datasheets and the unit search.
(function (root) {
  'use strict';

  const UI = root.WHUI;
  const Army = root.WHArmy;
  const { esc, button } = UI;
  const { emblem } = root.WHArt;

  const stat = (label, value) => `<span class="stat"><b>${label}</b>${esc(value)}</span>`;
  const profileLine = (p) =>
    stat('M', `${p.M}"`) + stat('T', p.T) + stat('SV', `${p.Sv}+`) + (p.invuln_sv ? stat('INV', `${p.invuln_sv}+`) : '') +
    stat('W', p.W) + stat('LD', `${p.Ld}+`) + stat('OC', p.OC);

  const keywordText = (k) => {
    const name = k.id.replace(/-/g, ' ').toUpperCase();
    // One source weapon has Anti without a named target.
    if (k.id === 'anti' && k.target_keyword) return `ANTI-${k.target_keyword.toUpperCase()} ${k.threshold}+`;
    if (k.id === 'anti') return `ANTI ${k.threshold}+ (check datasheet)`;
    const target = k.target_keyword || (k.required_target_keywords_any || []).join('/') ||
      (k.excluded_target_keywords ? `non-${k.excluded_target_keywords.join('/')}` : '');
    return name + (k.value ? ` ${k.value}` : '') + (target ? `: ${target.toUpperCase()}` : '');
  };
  const abilityText = (a) => `${a.name}${a.value ? ` ${a.value}` : ''}`;

  function weaponTable(factionId, weaponIds) {
    const weapons = UI.faction(factionId).weapons;
    const rows = weaponIds.flatMap((id) =>
      (weapons[id] ? weapons[id].profiles : []).map((p) => {
        const s = p.stats;
        return `<tr><td>${esc(p.name)}<small>${p.keywords.map((k) => esc(keywordText(k))).join(', ')}</small></td>
          <td>${p.range === 'Melee' ? 'Melee' : `${esc(p.range)}"`}</td><td>${esc(s.A)}</td>
          <td>${p.range === 'Melee' ? `${s.WS}+` : s.BS == null ? 'auto' : `${s.BS}+`}</td>
          <td>${esc(s.S)}</td><td>${esc(s.AP)}</td><td>${esc(s.D)}</td></tr>`;
      }),
    );
    return `<div class="scroll"><table><thead><tr><th>Weapon</th><th>Range</th><th>A</th><th>Hit</th><th>S</th><th>AP</th><th>D</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }

  // Weapon and wargear ids this unit is currently equipped with.
  const equipped = (unit) => [...new Set(Object.values(unit.loadout).flatMap((items) => Object.keys(items).filter((id) => items[id] > 0)))];

  function datasheet(factionId, sheet) {
    const faction = UI.faction(factionId);
    const otherFaction = (side) => UI.state.armies[side].units.length && UI.state.armies[side].faction !== factionId;
    const addButton = (side, label) =>
      otherFaction(side)
        ? `<span class="muted">${label}: that army is ${esc(UI.faction(UI.state.armies[side].faction).name)}</span>`
        : button(`Add to ${label}`, 'addUnit', { side, faction: factionId, sheet: sheet.id });
    return `<article class="card sheet">
      <h2>${emblem(factionId, 'emblem large')}${esc(sheet.name)}</h2>
      <p class="muted">${esc(faction.name)} · ${sheet.points.filter((p) => (p.unit_count_min || 1) === 1).map((p) => `${p.models} model${p.models > 1 ? 's' : ''}: ${p.cost} pts`).join(' · ')}</p>
      ${sheet.profiles.map((p) => `<div class="profile"><em>${esc(p.name)}</em>${profileLine(p)}</div>`).join('')}
      ${weaponTable(factionId, [...new Set([...sheet.models.flatMap((m) => m.template.map((t) => t.id)), ...sheet.options.map((o) => o.id)])])}
      <p><b>Abilities:</b> ${sheet.abilities.map((a) => esc(abilityText(a))).join(', ') || 'none'}</p>
      <p><b>Keywords:</b> ${sheet.keywords.map(esc).join(', ')}</p>
      ${sheet.leads.length ? `<p><b>Can lead:</b> ${sheet.leads.map((id) => esc((faction.units.find((u) => u.id === id) || { name: id }).name)).join(', ')}</p>` : ''}
      ${sheet.transport ? `<p><b>Transport capacity:</b> ${esc(sheet.transport)}</p>` : ''}
      <div class="row">${addButton('me', 'my army')} ${addButton('them', 'opponent')} ${button('Use as target', 'targetSheet', { faction: factionId, sheet: sheet.id })}</div>
    </article>`;
  }

  // "Intercessor Sergeant" -> "Sergeant"; the full name is in the tooltip.
  const shortName = (name) => name.split(' with ')[0].split(' ').pop();

  // A unit in play: status, wounds per model, damage entry and phase controls.
  UI.unitCard = (side, unit, controls = '', phase = null) => {
    const sheet = UI.sheet(unit);
    const models = Army.allModels(unit);
    const status = Army.strength(unit);
    const key = `unit-${unit.uid}`;
    const open = UI.screen.open[key];
    const names = [unit.name, ...unit.leaders.map((l) => l.name)].join(' + ');
    const badges = [
      status.destroyed ? 'Destroyed' : status.atHalf ? 'Half strength or less' : '',
      unit.shocked ? 'Battle-shocked' : '',
      unit.flags.reserves ? 'In reserves' : '',
      unit.flags.move ? { stationary: 'Stationary', normal: 'Moved', advance: `Advanced ${unit.flags.advanceRoll || ''}"`, fallback: 'Fell back', ingress: 'Arrived' }[unit.flags.move] : '',
      unit.flags.shot ? 'Has shot' : '',
      unit.flags.charged ? 'Charged (Fights First)' : '',
      unit.flags.fought ? 'Has fought' : '',
    ].filter(Boolean);
    const left = models.reduce((n, m) => n + m.w, 0);
    const max = models.reduce((n, m) => n + m.max, 0);
    const abilities = [unit, ...unit.leaders]
      .flatMap((u) => UI.sheet(u).abilities)
      .filter((a) => phase && a.phases.includes(phase));
    const wounds = models
      .map((m, i) => `<span class="model${m.w === 0 ? ' dead' : m.w < m.max ? ' hurt' : ''}" title="${esc(m.name)}">
        ${button('−', 'wound', { side, unit: unit.uid, i, n: -1 })}<span>${esc(shortName(m.name))} <b>${m.w}</b>/${m.max}</span>${button('+', 'wound', { side, unit: unit.uid, i, n: 1 })}</span>`)
      .join('');
    return `<article class="card unit${status.destroyed ? ' gone' : ''}">
      <header>${emblem(unit.faction)}${button(`${open ? '▾' : '▸'} ${esc(names)}`, 'toggle', { key }, 'link')}
        <span class="muted">${models.filter((m) => m.w > 0).length}/${models.length} models · ${left}/${max} W</span></header>
      <div class="badges">${badges.map((b) => `<span class="badge">${esc(b)}</span>`).join('')}</div>
      ${abilities.length ? `<p class="abilities">Check this phase: ${[...new Set(abilities.map(abilityText))].map(esc).join(', ')}</p>` : ''}
      ${controls ? `<div class="row">${controls}</div>` : ''}
      ${open ? `<div class="profile">${profileLine(sheet.profiles[0])}</div>
        <div class="wounds">${wounds}</div>
        <div class="row">
          <label>Failed saves <input id="f-${unit.uid}" type="number" min="1" value="1"></label>
          <label>Damage each <input id="d-${unit.uid}" type="number" min="1" value="1"></label>
          ${button('Apply damage', 'damage', { side, unit: unit.uid })}
          <label>Mortal wounds <input id="m-${unit.uid}" type="number" min="1" value="1"></label>
          ${button('Apply mortals', 'mortals', { side, unit: unit.uid })}
        </div>
        ${[unit, ...unit.leaders].map((u) => weaponTable(u.faction, equipped(u).filter((id) => UI.faction(u.faction).weapons[id]))).join('')}
        <p class="muted">${[...new Set([unit, ...unit.leaders].flatMap((u) => UI.sheet(u).abilities.map(abilityText)))].map(esc).join(', ')}</p>
        <label class="wide">Notes <input id="n-${unit.uid}" data-change="note" data-side="${side}" data-unit="${unit.uid}" value="${esc(unit.notes)}" placeholder="Your own reminders for this unit"></label>` : ''}
    </article>`;
  };

  const inputNumber = (id) => Math.max(0, Math.floor(Number(document.getElementById(id).value) || 0));
  const withUnit = (d, fn) =>
    UI.change((g) => {
      const unit = g.armies[d.side].units.find((u) => u.uid === d.unit);
      if (unit) fn(unit, g);
    });

  UI.actions.wound = (d) =>
    withUnit(d, (unit) => {
      const m = Army.allModels(unit)[Number(d.i)];
      m.w = Math.max(0, Math.min(m.max, m.w + Number(d.n)));
    });
  UI.actions.damage = (d) => {
    const saves = inputNumber(`f-${d.unit}`);
    const damage = inputNumber(`d-${d.unit}`);
    withUnit(d, (unit, g) => {
      for (let i = 0; i < saves; i++) Army.applyDamage(unit, damage);
      root.WHGame.log(g, `${unit.name}: ${saves} failed save(s) at ${damage} damage`);
    });
  };
  UI.actions.mortals = (d) => {
    const n = inputNumber(`m-${d.unit}`);
    withUnit(d, (unit, g) => {
      Army.applyMortals(unit, n);
      root.WHGame.log(g, `${unit.name}: ${n} mortal wound(s)`);
    });
  };
  UI.actions.note = (d, el) =>
    withUnit(d, (unit) => {
      unit.notes = el.value;
    });

  UI.actions.addUnit = (d) => {
    UI.change((g) => {
      const army = g.armies[d.side];
      if (army.faction !== d.faction) {
        if (army.units.length) return;
        army.faction = d.faction;
        army.detachments = [];
      }
      army.units.push(Army.createUnit(UI.data, d.faction, d.sheet));
    });
    UI.screen.message = `Added to ${d.side === 'me' ? 'your army' : 'the opponent army'}.`;
  };

  function matches() {
    const words = UI.screen.search.toLowerCase().split(/\s+/).filter(Boolean);
    // Ignore accents and apostrophes so "ardmob" finds "’Ardmob".
    const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'\u2019]/g, '');
    return UI.data.factions
      .filter((f) => !UI.screen.searchFaction || f.id === UI.screen.searchFaction)
      .flatMap((f) => f.units.map((u) => ({ f, u })))
      .filter(({ u }) => words.every((w) => plain(u.name).includes(plain(w))));
  }

  UI.views.search = () => {
    const found = matches();
    const selected = UI.screen.sheet;
    const sheet = selected && Army.findDatasheet(UI.data, selected.faction, selected.sheet);
    return `<div class="row">
        <input id="search" type="search" data-input="search" placeholder="Search unit names (e.g. intercessor, boyz)" value="${esc(UI.screen.search)}">
        <select id="searchFaction" data-change="searchFaction">${UI.options([['', 'All four factions'], ...UI.data.factions.map((f) => [f.id, f.name])], UI.screen.searchFaction)}</select>
      </div>
      <div class="split">
        <div class="list"><p class="muted">${found.length} units</p>${found
          .slice(0, 80)
          .map(({ f, u }) => button(`${emblem(f.id)}<span>${esc(u.name)}<small>${esc(f.name)}</small></span>`, 'showSheet', { faction: f.id, sheet: u.id }, selected && selected.sheet === u.id ? 'item on' : 'item'))
          .join('')}${found.length > 80 ? '<p class="muted">Keep typing to narrow the list.</p>' : ''}</div>
        <div>${sheet ? datasheet(selected.faction, sheet) : '<p class="muted">Pick a unit to see its datasheet.</p>'}</div>
      </div>`;
  };

  UI.actions.search = (d, el) => {
    UI.screen.search = el.value;
  };
  UI.actions.searchFaction = (d, el) => {
    UI.screen.searchFaction = el.value;
  };
  UI.actions.showSheet = (d) => {
    UI.screen.sheet = { faction: d.faction, sheet: d.sheet };
  };
})(window);
