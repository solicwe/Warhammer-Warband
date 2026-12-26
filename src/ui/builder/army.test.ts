// What the pages of the builder do to an army, and whom they offer to join whom.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ArmyList, ArmyUnitEntry, FactionData } from '../../engine/types';
import { armyOf, armyText } from './army';
import { cargoOf, loadText, placeName, placeOf, ridesFor, squadsFor, startOf } from './joins';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
const SM = load('SM'), AM = load('AM'), ORK = load('ORK'), NEC = load('NEC');

/** An army that changes under the hand, as on the screen. */
function army(faction: FactionData, units: [string, number, Partial<ArmyUnitEntry>?][], extra: Partial<ArmyList> = {}) {
  let list: ArmyList = { name: 'Test', factionId: faction.id, battleSize: 'strike-force', detachments: [], units: units.map(([datasheet, models, x], i) => ({ uid: `u${i}`, datasheet, models, pts: 0, ...x })), ...extra };
  return { get now() { return armyOf(list, faction, (l) => { list = l; }); }, unit: (uid: string) => list.units.find((u) => u.uid === uid)!, names: () => list.units.map((u) => u.datasheet) };
}

describe('units', () => {
  it('a new unit stands beside the ones of its own datasheet, a new datasheet at the end', () => {
    const a = army(SM, [['Intercessor Squad', 5], ['Eliminator Squad', 3]]);
    a.now.add(a.now.sheetOf('Intercessor Squad')!, 10);
    a.now.add(a.now.sheetOf('Captain')!);
    expect(a.names()).toEqual(['Intercessor Squad', 'Intercessor Squad', 'Eliminator Squad', 'Captain']);
    expect(a.now.list.units[1].models).toBe(10);
  });

  it('a copy is no Warlord, has no Enhancement, joins nobody and starts in no transport', () => {
    const a = army(SM, [['Impulsor', 1], ['Intercessor Squad', 5, { embarkIn: 'u0' }], ['Captain', 1, { attachTo: 'u1', warlord: true, enhancement: 'Artificer Armour', enhancementPts: 10 }]]);
    a.now.duplicate(a.unit('u2')); a.now.duplicate(a.unit('u1'));
    for (const u of a.now.list.units.filter((x) => !/^u\d$/.test(x.uid))) expect(u).toMatchObject({ warlord: false, enhancement: undefined, attachTo: undefined, embarkIn: undefined });
  });

  it('taking a unit out leaves the ones that joined it or rode in it in the army', () => {
    const a = army(SM, [['Impulsor', 1], ['Intercessor Squad', 5, { embarkIn: 'u0' }], ['Captain', 1, { attachTo: 'u1' }]]);
    a.now.remove('u0'); expect(a.unit('u1').embarkIn).toBeUndefined();
    a.now.remove('u1'); expect(a.unit('u2').attachTo).toBeUndefined();
  });

  it('a group starts in one place: the setting is on its squad, whichever of them it was made on', () => {
    const a = army(SM, [['Impulsor', 1], ['Intercessor Squad', 5], ['Captain', 1, { attachTo: 'u1', reserve: 'reserves' }]]);
    a.now.setStart(a.unit('u2'), { embarkIn: 'u0' });
    expect(a.unit('u1').embarkIn).toBe('u0'); expect(a.unit('u2').reserve).toBeUndefined();
    a.now.setStart(a.unit('u1'), { reserve: 'reserves' });
    expect(a.unit('u1')).toMatchObject({ embarkIn: undefined, reserve: 'reserves' });
    a.now.setStart(a.unit('u2'), { reserve: undefined });
    expect(startOf(a.now, a.unit('u1')).now).toBeUndefined();
  });

  it('an Enhancement moves to the unit that takes it; there is one Warlord', () => {
    const a = army(SM, [['Captain', 1, { warlord: true, enhancement: 'Artificer Armour', enhancementPts: 10 }], ['Lieutenant', 1]]);
    a.now.setEnhancement('u1', { name: 'Artificer Armour', pts: 10 }); a.now.setWarlord('u1', true);
    expect(a.unit('u0')).toMatchObject({ enhancement: undefined, warlord: false });
    expect(a.unit('u1')).toMatchObject({ enhancement: 'Artificer Armour', warlord: true });
  });
});

describe('Detachments and Chapters', () => {
  const dets = SM.detachments.filter((d) => !d.subfaction && d.forceDisposition);

  it('one that does not fit takes the place of the others, and takes their Enhancements with it', () => {
    const big = dets.find((d) => d.dp === 3)!, small = dets.find((d) => d.dp === 1)!;
    const a = army(SM, [['Captain', 1, { enhancement: big.enhancements[0].name, enhancementPts: 5 }]], { detachments: [big.name] });
    expect(a.now.detachmentState(small.name)).toMatchObject({ on: false, clash: [], over: true, blocked: true });
    a.now.pickDetachment(small.name);
    expect(a.now.list.detachments).toEqual([small.name]); expect(a.unit('u0').enhancement).toBeUndefined();
    a.now.pickDetachment(small.name); expect(a.now.list.detachments).toEqual([]);
  });

  it('two with the same unique tag cannot stand together: the new one replaces only that one', () => {
    const tag = dets.find((d) => d.unique && d.dp === 1 && dets.some((x) => x !== d && x.unique === d.unique && x.dp === 1))!;
    const twin = dets.find((x) => x !== tag && x.unique === tag.unique && x.dp === 1)!, free = dets.find((x) => !x.unique && x.dp === 1)!;
    const a = army(SM, [], { detachments: [free.name, tag.name] });
    expect(a.now.detachmentState(twin.name).clash).toEqual([tag.name]);
    a.now.pickDetachment(twin.name); expect(a.now.list.detachments).toEqual([free.name, twin.name]);
  });

  it('an Incursion army may take one Detachment of 3 points on its own: it is not counted as too many', () => {
    const big = dets.find((d) => d.dp === 3)!, a = army(SM, [], { battleSize: 'incursion', detachments: [big.name] });
    expect(a.now.tooMany).toBe(false); expect(a.now.dpText).toBe('3 Detachment Points');
    expect(army(SM, [], { battleSize: 'incursion', detachments: [big.name, dets.find((d) => d.dp === 1)!.name] }).now.tooMany).toBe(true);
  });

  it('another Chapter keeps the units everybody may have and says how many it lost', () => {
    const a = army(SM, [['Marneus Calgar', 3], ['Intercessor Squad', 5]], { subfaction: 'ULTRAMARINES' });
    expect(a.now.setChapter('BLOOD ANGELS')).toBe(1); expect(a.names()).toEqual(['Intercessor Squad']);
  });
});

describe('who joins whom', () => {
  it('a squad with a Leader offers other Leaders in its place, and a free Support place', () => {
    const a = army(SM, [['Intercessor Squad', 5], ['Captain', 1, { attachTo: 'u0' }], ['Lieutenant', 1]]);
    const lead = placeOf(a.now, a.unit('u0'), 'leader'), support = placeOf(a.now, a.unit('u0'), 'support');
    expect(lead.now.map((u) => u.uid)).toEqual(['u1']);
    expect(lead.fresh.length).toBeGreaterThan(0); expect(lead.fresh.every((x) => x.leave.join() === 'u1')).toBe(true);
    expect(support.here.map((x) => x.u.uid)).toEqual(['u2']); expect(support.here[0].leave).toEqual([]);
  });

  it('a Command Squad has a Bodyguard place: a second LOYAL PROTECTOR takes the place of the first', () => {
    const a = army(AM, [['Cadian Command Squad', 5], ['Nork Deddog', 1, { attachTo: 'u0' }], ['Ogryn Bodyguard', 1]]);
    expect(placeName(a.now, a.unit('u0'), 'leader')).toBe('Bodyguard');
    const { now, here } = placeOf(a.now, a.unit('u0'), 'leader');
    expect(now.map((u) => u.uid)).toEqual(['u1']); expect(here).toEqual([{ u: a.unit('u2'), leave: ['u1'] }]);
    a.now.join('u2', 'u0', here[0].leave);
    expect([a.unit('u1').attachTo, a.unit('u2').attachTo]).toEqual([undefined, 'u0']);
  });

  it('the Crypteks’ helpers join a squad a Cryptek leads', () => {
    const helper = NEC.datasheets.find((d) => d.keywords.includes('CRYPTEK RETINUE') || /Cryptothralls/.test(d.name))!;
    const a = army(NEC, [['Necron Warriors', 10], [helper.name, 2]]);
    expect(squadsFor(a.now, a.unit('u1')).here).toEqual([]);
    a.now.add(a.now.sheetOf('Technomancer')!, 1, { attachTo: 'u0' });
    expect(squadsFor(a.now, a.unit('u1')).here.map((u) => u.uid)).toEqual(['u0']);
  });

  it('a transport counts everybody that rides, a Command Squad’s own bodyguard too', () => {
    const a = army(AM, [['Chimera', 1], ['Cadian Shock Troops', 10], ['Cadian Command Squad', 5, { attachTo: 'u1' }], ['Ogryn Bodyguard', 1, { attachTo: 'u2' }]]);
    // 10 + 5 models and an Ogryn for 3
    expect(ridesFor(a.now, a.unit('u3')).here[0].room).toMatchObject({ need: 18, capacity: 12, full: true });
  });

  it('a unit that is not in 11th edition rides in nothing and is no passenger', () => {
    const a = army(ORK, [['Trukk', 1], ['Boyz', 10], ['Some Old Unit', 5]]);
    expect(ridesFor(a.now, a.unit('u2'))).toMatchObject({ here: [], fresh: [] });
    expect(cargoOf(a.now, a.unit('u0'))!.here.map((x) => x.r.uid)).toEqual(['u1']);
    expect(loadText(cargoOf(a.now, a.unit('u0'))!.load)).toBe('0 of 12');
  });

  it('a transport offers a new unit only in the sizes it has room for', () => {
    const a = army(SM, [['Impulsor', 1], ['Captain', 1, { embarkIn: 'u0' }]]);
    const sizes = (name: string) => cargoOf(a.now, a.unit('u0'))!.fresh.find((x) => x.d.name === name)?.sizes;
    // 7 places, one taken: 5 Intercessors have room and 10 have not, 5 Heavy Intercessors need two places each
    expect([sizes('Intercessor Squad'), sizes('Heavy Intercessor Squad')]).toEqual([[5], undefined]);
    a.now.add(a.now.sheetOf('Intercessor Squad')!, 5, { embarkIn: 'u0' });
    expect(sizes('Intercessor Squad')).toBeUndefined(); expect(sizes('Lieutenant')).toEqual([1]);
  });
});

it('the shared text lists every unit with its price and what was chosen for it', () => {
  const a = army(SM, [['Captain', 1, { warlord: true, enhancement: 'Artificer Armour', enhancementPts: 10 }], ['Intercessor Squad', 5]], { detachments: ['Gladius Task Force'] });
  const text = armyText(a.now);
  expect(text).toContain('Test (Space Marines)\nGladius Task Force, '); expect(text).toMatch(/Captain \(1\): \d+ pts, Warlord, Artificer Armour/); expect(text).toMatch(/Intercessor Squad \(5\): \d+ pts/);
});
