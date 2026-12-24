// Original artwork references. Phase icons are inline so they take the colour of their surroundings.
(function (root) {
  'use strict';

  const icon = (paths) =>
    `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

  const PHASE_ICONS = {
    command: icon('<path d="M5 21V3M5 4h13l-3 4.5 3 4.5H5"/>'),
    movement: icon('<path d="M4 6l7 6-7 6M13 6l7 6-7 6"/>'),
    shooting: icon('<circle cx="12" cy="12" r="7"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>'),
    charge: icon('<path d="M13 2L5 14h6l-1 8 9-13h-6z"/>'),
    fight: icon('<path d="M4 4l13 13M20 4L7 17M14 20l6-6M4 14l6 6"/>'),
  };

  const emblem = (factionId, cls = 'emblem') => `<img class="${cls}" src="assets/emblem-${factionId}.svg" alt="">`;

  root.WHArt = { PHASE_ICONS, emblem };
})(window);
