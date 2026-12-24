# Warhamr Turn Guide

A turn assistant for Warhammer 40,000 (11th edition) that keeps a game moving. It covers Orks, Necrons, Adeptus Mechanicus and Space Marines.

**To run it, double-click `index.html`.** There is nothing to install, no server, and it works offline. The game saves itself in the browser.

## Playing a game

1. **Armies:** pick a faction for yourself and your opponent, choose detachments, add units, set unit sizes and equipment, attach leaders.
2. **Turn Guide:** choose who goes first, then work through Command, Movement, Shooting, Charge and Fight. Each phase shows a checklist, the stratagems you can use right now, and the actions for each unit.
3. **Shoot… / Fight…** on a unit opens the **Calculator** with the needed hit, wound and save rolls. You roll your own dice: the Calculator shows how many to pick up and the number needed at each step in large type, then takes the failed saves and applies the damage.
4. **Unit Search** finds any datasheet in the four factions.

## What it tracks

- CP (1 each per Command phase), primary and secondary VP, battle round, turn and phase, with undo
- Wounds per model, mortal wounds, half-strength and battle-shock
- Stratagem limits: CP, phase, whose turn, once per phase, one per unit per phase
- Army rules: Waaagh!, Reanimation Protocols, Doctrina Imperatives, Combat Doctrines
- Weapon abilities in the calculator (Rapid Fire, Blast, Melta, Heavy, Lethal and Sustained Hits, Anti, Devastating Wounds and the rest), cover, and the ±1 cap on hit and wound rolls

## Artwork

The banner, faction emblems and phase icons in `assets/` and `src/art.js` were drawn for this project. They use no Games Workshop artwork or symbols and no third-party images.

## What it does not do

- **Datasheet abilities and detachment rules are not applied for you.** Their names are shown in the relevant phase; use the calculator's modifiers for their effects.
- **Detachment stratagems show name, CP and timing only.** Read the effect in your codex.
- Hazardous rolls, Deadly Demise, terrain, movement distances and coherency are up to you.
- Combat Patrol and Legends datasheets are left out.
- Space Marines means the generic datasheets; chapter-specific units (Blood Angels, Space Wolves and so on) are not included.
- It warns when more than two characters are attached, but cannot tell a Leader from a Support unit.
- Points and equipment limits come from community data. Check your list in the official app before a tournament.

## Sources

- Turn sequence, attack sequence, core stratagems and weapon abilities: [Warhammer 40,000 Core Rules, 11th edition](https://assets.warhammer-community.com/eng_01-06_warhammer40k_new40k_core_rules-was6fbu1ix-hfewhmxyiy.pdf) and the [9 December 2026 update](https://40k-rules.warhammer-community.com/en/update-log/1.7)
- Army rules: summarised from Wahapedia's 11th edition faction pages
- Unit data: [40kdc-data](https://github.com/wn-mitch/40kdc-data), dataslate 2026-12-09 (see `ATTRIBUTION.md`)

## Updating after a balance change

```sh
git clone --depth 1 https://github.com/wn-mitch/40kdc-data ../40kdc-data
node tools/build-data.js ../40kdc-data
npm test
```

Rules text in `src/content.js` and `src/rules.js` is maintained by hand.

## Testing

`npm test` needs Node 22 or later. It runs the rules tests, then drives the app in headless Edge or Chrome: every datasheet and weapon, a full five-round battle per faction, saving and importing, and a phone-width layout check. Set `BROWSER` to the browser's path if it is not found, and `SHOTS` to a folder to save screenshots. `npm run test:logic` skips the browser.

---

The code and artwork are MIT licensed (see `LICENSE`). The unit data is CC BY 4.0 (see `ATTRIBUTION.md`). Neither grants any rights to Games Workshop's names or rules.

Unofficial fan project for personal use. Not affiliated with or endorsed by Games Workshop. Warhammer 40,000 and related names are trademarks of Games Workshop.
