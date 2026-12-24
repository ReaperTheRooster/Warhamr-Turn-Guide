// Turn structure, core stratagems and army rules, summarised from the 11th edition rules.
(function (root) {
  'use strict';

  const PHASES = [
    { id: 'command', name: 'Command' },
    { id: 'movement', name: 'Movement' },
    { id: 'shooting', name: 'Shooting' },
    { id: 'charge', name: 'Charge' },
    { id: 'fight', name: 'Fight' },
  ];

  // Checklist per phase. "mine" = my turn, "theirs" = what matters during the opponent's turn.
  const STEPS = {
    command: {
      mine: [
        'Resolve "start of turn" and "start of Command phase" rules (army rule choices happen here).',
        'Both players gain 1 CP (added for you automatically).',
        'Battle-shock: roll 2D6 vs Leadership for each unit that is battle-shocked or at/below half-strength (listed below).',
        'Use other Command phase abilities.',
        '"End of Command phase" rules, then check mission scoring.',
      ],
      theirs: [
        'Both players gain 1 CP (added for you automatically).',
        'Opponent takes their battle-shock rolls and uses Command abilities.',
        'Check whether your mission scores at this point.',
      ],
    },
    movement: {
      mine: [
        '"Start of Movement phase" rules.',
        'Select every unit once: Remain Stationary, Normal, Advance (+D6"), Fall Back, Disembark or Ingress.',
        'Coherency: within 2" of one model and 9" of all models. Engagement range is 2" (5" vertically).',
        'Reserves arrive from battle round 2: within 6" of a board edge and more than 8" from enemies (not in the enemy zone before round 3).',
        '"End of Movement phase" rules.',
      ],
      theirs: [
        'At the END of their Movement phase you may use Fire Overwatch or Rapid Ingress.',
      ],
    },
    shooting: {
      mine: [
        '"Start of Shooting phase" rules.',
        'For each unit pick a shooting type: Normal, Assault (advanced), Close-quarters (engaged) or Indirect.',
        'Declare all targets before rolling, then resolve hit, wound, save and damage (use the Calculator).',
        'Roll Hazardous tests after the unit finishes attacking.',
        '"End of Shooting phase" rules.',
      ],
      theirs: [
        'At the START of their Shooting phase you may use Smokescreen.',
        'Make your saves and record wounds on your units below.',
      ],
    },
    charge: {
      mine: [
        '"Start of Charge phase" rules.',
        'Declare one charge at a time: unit must be within 12", not engaged, and not have advanced or fallen back.',
        'Roll 2D6, then pick targets within that distance. You must end engaged with every target and no one else.',
        'Charging units gain Fights First until the end of the turn.',
        '"End of Charge phase" rules.',
      ],
      theirs: [
        'At the END of their Charge phase you may use Heroic Intervention.',
      ],
    },
    fight: {
      mine: [
        'Pile in (up to 3"): you move all your eligible units first, then your opponent.',
        'Fights First units alternate, starting with you (the active player).',
        'Then the remaining units alternate. A unit that is now unengaged may make an Overrun fight.',
        'Consolidate (up to 3"): Ongoing, Engaging or Objective. You move first.',
        'End of turn: remove models to restore coherency, resolve "end of turn" rules and score the mission.',
      ],
      theirs: [
        'Pile in (up to 3"): your opponent moves first, then you.',
        'Fights First units alternate, starting with your opponent. Counteroffensive can jump the queue.',
        'Then the remaining units alternate, including Overrun fights.',
        'Consolidate (up to 3"): your opponent moves first.',
        'End of turn: restore coherency, resolve "end of turn" rules and score the mission.',
      ],
    },
  };

  const CORE_STRATAGEMS = [
    { id: 'command-re-roll', name: 'Command Re-roll', cp: 1, phases: ['command', 'movement', 'shooting', 'charge', 'fight'], turn: 'either',
      text: 'Re-roll one advance, charge, damage, hazard, hit, save, wound or number-of-attacks roll.' },
    { id: 'insane-bravery', name: 'Insane Bravery', cp: 1, phases: ['command'], turn: 'your-turn', oncePerBattle: true, needsUnit: true,
      text: 'Battle-shock step, before rolling: that battle-shock roll passes automatically. Once per battle.' },
    { id: 'explosives', name: 'Explosives', cp: 1, phases: ['shooting'], turn: 'your-turn', keywords: ['Explosives', 'Grenades'],
      text: 'Unit that could shoot and did not advance: pick an enemy within 8" and roll 6D6; each 4+ is a mortal wound.' },
    { id: 'crushing-impact', name: 'Crushing Impact', cp: 1, phases: ['charge'], turn: 'your-turn', keywords: ['Monster', 'Vehicle'],
      text: 'After its charge: roll D6 equal to the model\'s Toughness. Each 5+ = 1 mortal wound on the enemy, each 1 = 1 on you (max 6 each).' },
    { id: 'epic-challenge', name: 'Epic Challenge', cp: 1, phases: ['fight'], turn: 'either', keywords: ['Character'],
      text: 'One Character model\'s melee weapons gain Precision this phase.' },
    { id: 'rapid-ingress', name: 'Rapid Ingress', cp: 1, phases: ['movement'], turn: 'opponent-turn', minRound: 2, needsUnit: true,
      text: 'End of their Movement phase: one unit in reserves (not Aircraft) arrives. Not in battle round 1.' },
    { id: 'fire-overwatch', name: 'Fire Overwatch', cp: 1, phases: ['movement'], turn: 'opponent-turn', excludeKeywords: ['Titanic'], needsUnit: true,
      text: 'End of their Movement phase: an unengaged unit shoots one visible enemy within 24". Only unmodified 6s hit.' },
    { id: 'smokescreen', name: 'Smokescreen', cp: 1, phases: ['shooting'], turn: 'opponent-turn', keywords: ['Smoke'],
      text: 'Start of their Shooting phase: your Smoke unit (and units it screens) has the Benefit of Cover.' },
    { id: 'heroic-intervention', name: 'Heroic Intervention', cp: 1, phases: ['charge'], turn: 'opponent-turn', extraCp: 1,
      extraLabel: 'Into the Fray: any enemy within 6", roll capped at 6',
      text: 'End of their Charge phase: an unengaged unit within 12" of the enemy charges (only at units that charged, unless you pay +1CP).' },
    { id: 'counteroffensive', name: 'Counteroffensive', cp: 2, phases: ['fight'], turn: 'opponent-turn',
      text: 'After an enemy unit fights: your unit gains Fights First and must fight next.' },
  ];

  // Army rules. "toggle" entries are selectable during the game and feed the calculator.
  const ARMY_RULES = {
    orks: {
      title: 'Waaagh!',
      summary: 'Orks re-roll Advance rolls. War Cry (once per battle, start of a Command phase) makes them "riled up" until the end of the next turn: 5+ invulnerable save, ranged attacks gain Assault, and they can charge after advancing.',
      choices: [{ id: 'waaagh', name: 'Riled up (Waaagh!)' }],
    },
    necrons: {
      title: 'Reanimation Protocols',
      summary: 'At the end of your Command phase each Necron unit with this ability heals D3 wounds: damaged models first, then destroyed models return with 1 wound.',
      choices: [],
    },
    'adeptus-mechanicus': {
      title: 'Doctrina Imperatives',
      summary: 'At the start of each battle round pick one imperative for the whole army. Battleline bonuses apply to Battleline units and units within 6" of them.',
      choices: [
        { id: 'protector', name: 'Protector', summary: 'Ranged weapons gain Heavy and BS improves by 1. Battleline: melee attacks against the unit are -1 to hit.' },
        { id: 'conqueror', name: 'Conqueror', summary: 'Ranged weapons gain Assault and WS improves by 1. Battleline: AP improves by 1.' },
      ],
    },
    'adeptus-astartes': {
      title: 'Combat Doctrines',
      summary: 'Start of your Command phase: pick a doctrine, active until your next Command phase. Each can be picked once per battle unless a detachment says otherwise.',
      choices: [
        { id: 'devastator', name: 'Devastator', summary: 'Ranged attacks gain Assault.' },
        { id: 'tactical', name: 'Tactical', summary: 'Units can shoot and charge after falling back.' },
        { id: 'assault', name: 'Assault', summary: 'Units can charge after advancing.' },
      ],
    },
  };

  const api = { PHASES, STEPS, CORE_STRATAGEMS, ARMY_RULES };
  root.WHContent = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
