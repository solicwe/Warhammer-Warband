import { describe, expect, it } from 'vitest';
import { choiceKey, unitKit, syncList, wargearProblems } from './army';
import { load } from './testGame';
import type { ArmyList, ArmyUnitEntry, WargearPick } from './types';

// A saved army stores a wargear choice by its number. When a new card numbers its options another way, the unit must
// still carry the weapons the player chose.
const SM = load('SM'), GK = load('GK'), CSM = load('CSM'), AM = load('AM');
const sheet = (f: typeof SM, name: string) => f.datasheets.find((d) => d.name === name)!;
const list = (f: typeof SM, u: Partial<ArmyUnitEntry> & { datasheet: string; models: number }): ArmyList =>
  ({ name: 'saved', factionId: f.id, detachments: [], units: [{ uid: 'a', pts: 0, ...u }] } as unknown as ArmyList);
const kit = (f: typeof SM, l: ArmyList) => unitKit(sheet(f, l.units[0].datasheet), l.units[0]);
const pick = (opt: number, choice: number, count = 1): WargearPick => ({ opt, choice, count });

describe('the wargear of a saved army', () => {
  it('saved before 24 Dec 2026: the choice is found under its new number', () => {
    // Captain: plasma pistol was #0.1, power fist #1.0; the power fist is option 2 now
    const captain = syncList(list(SM, { datasheet: 'Captain', models: 1, wargear: [pick(0, 1), pick(1, 0)] }), SM);
    expect(kit(SM, captain)).toMatchObject({ plasmapistol: 1, powerfist: 1 });
    // the Sergeant's two options changed places
    const squad = syncList(list(SM, { datasheet: 'Intercessor Squad', models: 10, wargear: [pick(2, 0, 2), pick(1, 1), pick(0, 2)] }), SM);
    expect(kit(SM, squad)).toMatchObject({ grenadelauncher: 2, powerfist: 1, plasmapistol: 1, boltrifle: 9 });
    // an item that has another name now
    const terminators = syncList(list(GK, { datasheet: 'Brotherhood Terminator Squad', models: 5, wargear: [pick(1, 0)] }), GK);
    expect(kit(GK, terminators)).toMatchObject({ apothecarysnarthecium: 1, stormbolter: 4 });
  });

  it('one choice that several options give now is put together from them', () => {
    // the Lieutenant's old list held whole kits: the 27th was these four
    const lt = syncList(list(SM, { datasheet: 'Lieutenant', models: 1, wargear: [pick(0, 26)] }), SM);
    expect(kit(SM, lt)).toEqual({ neovolkitepistol: 1, mastercraftedpowerweapon: 1, powerfist: 1, stormshield: 1 });
    // a Chaos Biker keeps the combi-bolter beside the special weapon
    const bikers = syncList(list(CSM, { datasheet: 'Chaos Bikers', models: 3, wargear: [pick(2, 1)] }), CSM);
    expect(kit(CSM, bikers)).toMatchObject({ meltagun: 1, combibolter: 3 });
  });

  it('saved from now on: the choice is remembered in words, whatever number a later card gives it', () => {
    const l = syncList(list(SM, { datasheet: 'Intercessor Squad', models: 5, wargear: [pick(0, 1), pick(1, 2), pick(2, 0)] }), SM);
    const d = sheet(SM, 'Intercessor Squad');
    expect(l.units[0].wargear!.map((p) => p.key)).toEqual(l.units[0].wargear!.map((p) => choiceKey(d.wargearOptions![p.opt], p.choice)));
    expect(syncList(l, SM)).toBe(l); // nothing to change: the same object
    const turned = { ...d, optionsWere: undefined, wargearOptions: [...d.wargearOptions!].reverse().map((o) => ({ ...o, choices: [...o.choices].reverse() })) };
    const later = syncList(l, { ...SM, datasheets: SM.datasheets.map((x) => (x === d ? turned : x)) });
    expect(later.units[0].wargear).not.toEqual(l.units[0].wargear);
    expect(unitKit(turned, later.units[0])).toEqual(kit(SM, l));
  });

  it('a card whose name is spelled another way now is still found, and gets the new name', () => {
    const l = syncList(list(AM, { datasheet: 'Death Korps Of Krieg', models: 10, wargear: [pick(0, 3), pick(0, 4), pick(4, 0)] }), AM);
    expect(l.units[0]).toMatchObject({ datasheet: 'Death Korps of Krieg', pts: 65 });
    expect(kit(AM, l)).toMatchObject({ meltagun: 1, plasmagun: 1, powerweapon: 1, lasgun: 7 });
  });

  it('Detachments and Enhancements too: saved with a straight apostrophe, printed with a curly one', () => {
    const old = { ...list(SM, { datasheet: 'Captain', models: 1, enhancement: "Forged in Battle" }), detachments: ["Forgefather's Seekers", "Marshal's Household"] };
    const now = syncList(old, SM);
    expect(now.detachments).toEqual(['Forgefather’s Seekers', 'Marshal’s Household']);
    expect(syncList({ ...old, factionId: 'AC', detachments: ["Emperor's Chosen"], units: [] }, load('AC')).detachments).toEqual(['Emperor’s Chosen']);
  });

  it('a choice the card no longer gives is dropped, the rest stays, and the unit is legal', () => {
    // the ordinary Impulsor has no multi-melta (Black Templars only); its shield dome stays
    const l = syncList(list(SM, { datasheet: 'Impulsor', models: 1, wargear: [pick(3, 0)] }), SM);
    expect(l.units[0].wargear).toEqual([]);
    expect(wargearProblems(sheet(SM, 'Impulsor'), l.units[0])).toEqual([]);
  });
});
