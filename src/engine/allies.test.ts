import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALLIES, allySources, subPointsList, withAllies } from './allies';
import { buildUnits, validateList } from './army';
import type { ArmyList, FactionData } from './types';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
const merged = (id: string, group: string) => withAllies(load(id), allySources(id, group).map((src) => ({ src, data: load(src.id) })));
const SF = { points: 2000, dp: 3, unitLimit: 3, enhancements: 3 };
const list = (factionId: string, units: [string, number, boolean?][]): ArmyList => ({
  name: 't', factionId, battleSize: 'strike-force', detachments: [],
  units: units.map(([datasheet, models, warlord], i) => ({ uid: `u${i}`, datasheet, models, pts: 100, warlord })),
});
const allyErrs = (f: FactionData, l: ArmyList) => validateList(l, f, SF).filter((e) => /Freeblades|Dreadblades|Titanic|Agents|Daemonic|Allied/.test(e));

describe('allied units', () => {
  it('units of another book do not carry the Faction keyword of the army they join', () => {
    const keywords = (id: string, det: string, sheet: string) => buildUnits({ ...list(id, [[sheet, 10]]), detachments: [det] }, load(id), 0)[0].factionKeywords;
    expect(keywords('GC', 'Brood Brother Auxilia', 'Cadian Shock Troops')).toEqual(['ASTRA MILITARUM']);
    expect(keywords('GC', 'Final Day', 'Gargoyles')).toEqual(['TYRANIDS']);
    expect(keywords('GC', 'Final Day', 'Neophyte Hybrids')).toEqual(['GENESTEALER CULTS']);
    expect(keywords('QI', 'Questor Forgepact', 'Skitarii Rangers')).toEqual(['ADEPTUS MECHANICUS']);
    expect(keywords('QT', 'Iconoclast Fiefdom', 'Cultist Mob')).toEqual(['HERETIC ASTARTES']);
    expect(keywords('CD', 'Shadow Legion', 'Legionaries')).toEqual(['HERETIC ASTARTES']);
  });

  it('each army gets the allies its rules allow', () => {
    const csm = merged('CSM', 'Chaos');
    // as Wahapedia 11e (owner, 24 Nov 2026): Daemonic Pact for Chaos Space Marines and Chaos Knights
    expect([...new Set(csm.datasheets.map((d) => d.allyName).filter(Boolean))].sort()).toEqual(['Chaos Daemons', 'Chaos Knights']);
    expect(csm.datasheets.some((d) => d.name === 'War Dog Karnivore' && d.ally === 'QT')).toBe(true);
    const qt = merged('QT', 'Chaos');
    expect([...new Set(qt.datasheets.map((d) => d.allyName).filter(Boolean))]).toEqual(['Chaos Daemons']);
    // the Daemons book's Heretic Astartes units (Shadow Legion) are not daemons
    expect(qt.datasheets.some((d) => d.ally === 'CD' && d.factionKeywords.includes('HERETIC ASTARTES'))).toBe(false);
    expect(qt.datasheets.some((d) => d.name === 'Bloodletters' && d.ally === 'CD')).toBe(true);
    for (const [id, g] of [['DG', 'Chaos'], ['TS', 'Chaos'], ['WE', 'Chaos'], ['EC', 'Chaos']]) expect(merged(id, g).datasheets.some((d) => d.ally === 'CD'), id).toBe(false);
    // the Knights' cultists are not Dreadblades
    expect(csm.datasheets.find((d) => d.name === 'Cultist Mob')?.ally).toBeUndefined();
    const sm = merged('SM', 'Imperium');
    expect([...new Set(sm.datasheets.map((d) => d.ally).filter(Boolean))].sort()).toEqual(['AoI', 'QI', 'TL']);
    expect(sm.datasheets.find((d) => d.name === 'Skitarii Rangers')).toBeUndefined();
    expect(allySources('ORK', 'Xenos')).toEqual([]);
  });

  it('retains the originating faction for abilities on every allied datasheet', () => {
    for (const src of ALLIES) {
      const own = load(src.id);
      const hostId = src.id === 'QI' || src.id === 'TL' || src.id === 'AoI' ? 'SM' : 'CSM';
      const host = load(hostId);
      const datasheet = own.datasheets.find((d) => src.unit(d) && d.abilities.length > 0);
      expect(datasheet, `${src.id} has an allied datasheet with abilities`).toBeDefined();
      const faction = withAllies(host, [{ src, data: own }]);
      const units = buildUnits(list(hostId, [[datasheet!.name, datasheet!.models.length]]), faction, 0);
      expect(units[0].abilities.filter((a) => a.sheet === datasheet!.name).every((a) => a.faction === src.id)).toBe(true);
    }
  });

  it('checks each rule: one Titanic or three small Knights, one Titan, never the Warlord', () => {
    const sm = merged('SM', 'Imperium');
    expect(allyErrs(sm, list('SM', [['Armiger Helverin', 1], ['Armiger Warglaive', 2]]))).toEqual([]);
    expect(allyErrs(sm, list('SM', [['Knight Paladin', 1], ['Armiger Helverin', 1]])).join()).toMatch(/Freeblades/);
    expect(allyErrs(sm, list('SM', [['Warhound Titan', 1], ['Reaver Titan', 1]])).join()).toMatch(/Titanic Support/);
    expect(allyErrs(sm, list('SM', [['Knight Paladin', 1, true]])).join()).toMatch(/Warlord/);
    expect(allyErrs(sm, list('SM', [['Vindicare Assassin', 1], ['Callidus Assassin', 1], ['Eversor Assassin', 1]])).join()).toMatch(/at most 2 CHARACTER/);
  });

  it('the Daemonic Pact caps the points, needs Battleline per god, never the Warlord', () => {
    const csm = merged('CSM', 'Chaos');
    const d = csm.datasheets.filter((x) => x.ally === 'CD');
    const line = d.find((x) => x.keywords.includes('KHORNE') && x.keywords.includes('BATTLELINE'))!;
    const other = d.find((x) => x.keywords.includes('KHORNE') && !x.keywords.includes('BATTLELINE') && !x.keywords.includes('EPIC HERO'))!;
    expect(allyErrs(csm, list('CSM', [[other.name, other.models.length]])).join()).toMatch(/Khorne needs/);
    expect(allyErrs(csm, list('CSM', [[line.name, 10], [other.name, other.models.length]])).join()).not.toMatch(/Khorne needs/);
    const big = list('CSM', [[line.name, 10]]);
    big.units[0].pts = 600;
    expect(allyErrs(csm, big).join()).toMatch(/at most 500 pts/);
    expect(allyErrs(csm, list('CSM', [[line.name, 10, true]])).join()).toMatch(/Warlord/);
  });

  it('applies the Assigned Agents Retinue exemptions only when their matching Characters are present', () => {
    const sm = merged('SM', 'Imperium');
    expect(allyErrs(sm, list('SM', [['Inquisitor', 1], ['Inquisitorial Agents', 6], ['Inquisitorial Agents', 6], ['Inquisitorial Agents', 6]])).join()).not.toMatch(/at most 2 RETINUE/);
    expect(allyErrs(sm, list('SM', [['Inquisitorial Agents', 6], ['Inquisitorial Agents', 6], ['Inquisitorial Agents', 6]])).join()).toMatch(/at most 2 RETINUE/);
    expect(allyErrs(sm, list('SM', [['Rogue Trader Entourage', 4], ['Navigator', 1], ['Voidsmen-at-arms', 10], ['Voidsmen-at-arms', 10], ['Voidsmen-at-arms', 10], ['Voidsmen-at-arms', 10], ['Voidsmen-at-arms', 10]])).join()).toMatch(/at most 2 RETINUE/);
  });

});

// Owner, 21 Nov 2026: an army is not offered allied copies of its own units (Space Marines have their own Deathwatch)
it('Assigned Agents leaves out the requisitioned squads an army already has', () => {
  const sm = merged('SM', 'Imperium').datasheets.map((d) => d.name);
  expect(sm).not.toContain('Deathwatch Kill Team');
  expect(merged('GK', 'Imperium').datasheets.map((d) => d.name)).not.toContain('Grey Knights Terminator Squad');
  expect(merged('AS', 'Imperium').datasheets.map((d) => d.name)).not.toContain('Sisters of Battle Squad');
  expect(merged('AM', 'Imperium').datasheets.map((d) => d.name)).toContain('Deathwatch Kill Team');
});

// Thralls of the First Prince (Wahapedia 11e, owner 24 Nov 2026): a Chaos Daemons army takes the Heretic Astartes units
// of its book only with Shadow Legion, up to 500 / 1000 / 1500 pts, and then no Daemon Prince or Epic Hero but Be'lakor
it('Chaos Daemons: Heretic Astartes units only with Shadow Legion', () => {
  const cd = load('CD');
  const army = (det: string, units: [string, number, boolean?][]): ArmyList => ({ ...list('CD', units), detachments: [det] });
  const shadowErrs = (l: ArmyList) => validateList(l, cd, SF).filter((e) => /HERETIC ASTARTES|Shadow Legion/.test(e));
  expect(shadowErrs(army('Daemonic Incursion', [['Bloodthirster', 1, true], ['Raptors', 5]])).join()).toMatch(/only be included with the Shadow Legion/);
  expect(shadowErrs(army('Shadow Legion', [['Be’lakor', 1, true], ['Raptors', 5], ['Legionaries', 5]]))).toEqual([]);
  expect(shadowErrs(army('Shadow Legion', [['Be’lakor', 1, true], ['Skarbrand', 1]])).join()).toMatch(/Skarbrand cannot be included/);
  expect(shadowErrs(army('Shadow Legion', [['Be’lakor', 1, true], ['Daemon Prince of Chaos', 1]])).join()).toMatch(/Daemon Prince of Chaos cannot be included/);
  const many = army('Shadow Legion', [['Be’lakor', 1, true], ...Array.from({ length: 11 }, (): [string, number] => ['Legionaries', 10])]);
  expect(shadowErrs(many).join()).toMatch(/at most 1000 pts/);
});

it('a unit needs a Detachment that lets it in only when it lacks the army\'s own Faction keyword', () => {
  const guests = (id: string, dets: string[], sheet: string, models: number) => validateList({ ...list(id, [[sheet, models]]), detachments: dets }, load(id), SF).filter((e) => /need a Detachment/.test(e));
  // most Aeldari are ASURYANI and YNNARI both
  expect(guests('AE', ['Windrider Host'], 'Guardian Defenders', 11)).toEqual([]);
  expect(guests('AE', ['Windrider Host'], 'Yvraine', 1).join()).toMatch(/YNNARI units need a Detachment that allows them \(Devoted of Ynnead\)/);
  expect(guests('AE', ['Devoted of Ynnead'], 'Yvraine', 1)).toEqual([]);
  // the Astra Militarum of the Cult's book carry both keywords, and are guests all the same
  expect(guests('GC', ['Host of Ascension'], 'Cadian Shock Troops', 10).join()).toMatch(/ASTRA MILITARUM units need .+ \(Brood Brother Auxilia\)/);
  expect(guests('GC', ['Brood Brother Auxilia'], 'Cadian Shock Troops', 10)).toEqual([]);
});

// Owner, 28 Dec 2026 (screenshot): Final Day with Tyranids was told "ASTRA MILITARUM units can only be included with the
// Brood Brother Auxilia detachment", and showed the Tyranids limit twice
it('Genestealer Cults: each guest is held to its own Detachment, and its limit shows once', () => {
  const gc = load('GC'), army = (dets: string[], ...sheets: string[]): ArmyList => ({ ...list('GC', sheets.map((n): [string, number] => [n, 1])), detachments: dets });
  const errs = (l: ArmyList) => validateList(l, gc, SF).filter((e) => /can only be included|at most/.test(e));
  expect(errs(army(['Purestrain Broodswarm', 'Final Day'], 'The Red Terror', 'Deathleaper'))).toEqual([]);
  expect(errs(army(['Brood Brother Auxilia'], 'Cadian Castellan'))).toEqual([]);
  expect(errs(army(['Final Day'], 'Cadian Castellan')).join()).toMatch(/^ASTRA MILITARUM units can only/);
  expect(errs(army(['Brood Brother Auxilia'], 'Deathleaper')).join()).toMatch(/^TYRANIDS units can only/);
});

it('a Detachment shows its points limit for guests once', () => {
  for (const file of fs.readdirSync('public/data/factions')) {
    const f = JSON.parse(fs.readFileSync(`public/data/factions/${file}`, 'utf8')) as FactionData;
    for (const d of f.detachments ?? []) {
      const lines = subPointsList({ ...list(f.id, []), detachments: [d.name] }, f, 2000).filter((x) => x.fromDetachment && x.unit === 'pts');
      expect(lines.length, `${f.id} ${d.name}: ${lines.map((x) => x.label)}`).toBeLessThanOrEqual(1);
    }
  }
});
