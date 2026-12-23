import { describe, expect, it } from 'vitest';
import { allySources, withAllies } from './allies';
import { attachOptions, canLeaderAttach, enhancementOf, forChapter, validateList } from './army';
import { load } from './testGame';
import type { ArmyList, FactionData } from './types';

// Who may join which squad, and at what price, as the official points pages say (Munitorum Field Manual, 9 Dec 2026).
const SM = load('SM'), AS = load('AS');
const sheet = (f: FactionData, name: string) => f.datasheets.find((d) => d.name === name)!;

describe('who may lead whom', () => {
  it('only the squads on the official list', () => {
    const joins = (leader: string) => SM.datasheets.filter((d) => canLeaderAttach(sheet(SM, leader), d)).map((d) => d.name);
    expect(joins('Captain')).toContain('Intercessor Squad');
    // the old built-in table let any Captain lead these
    expect(joins('Captain')).not.toEqual(expect.arrayContaining(['Blood Claws']));
    expect(joins('Captain')).not.toEqual(expect.arrayContaining(['Death Company Marines']));
    expect(joins('Blood Angels Captain')).toHaveLength(5);
  });

  it('an Enhancement that opens another squad opens it to its bearer only', () => {
    const name = 'Catechism of Divine Penitence', e = enhancementOf(AS, name)!, det = AS.detachments.find((d) => d.enhancements.includes(e))!.name;
    const priest = sheet(AS, 'Ministorum Priest'), repentia = sheet(AS, 'Repentia Squad');
    expect([canLeaderAttach(priest, repentia), canLeaderAttach(priest, repentia, e)]).toEqual([false, true]);
    const list = (enhancement?: string): ArmyList => ({
      name: 't', factionId: 'AS', battleSize: 'strikeForce', detachments: [det],
      units: [{ uid: 'r', datasheet: 'Repentia Squad', models: 5, pts: 0 }, { uid: 'p', datasheet: 'Ministorum Priest', models: 1, pts: 0, enhancement, attachTo: 'r' }],
    });
    const joined = (l: ArmyList) => attachOptions(l, AS, { ...l.units[1], attachTo: undefined }).map((u) => u.uid);
    expect([joined(list()), joined(list(name))]).toEqual([[], ['r']]);
    const wrong = (l: ArmyList) => validateList(l, AS, { points: 2000, dp: 9, unitLimit: 9, enhancements: 9 }).filter((x) => /Ministorum Priest.*(?:join|lead|attach)/i.test(x));
    expect(wrong(list())).toHaveLength(1);
    expect(wrong(list(name))).toEqual([]);
  });

  it('Agents of the Imperium cost more in another army', () => {
    const AoI = load('AoI'), pts = (f: FactionData) => sheet(f, 'Callidus Assassin').points[0].options[0].pts;
    const src = allySources('SM', 'Imperium').find((s) => s.id === 'AoI')!;
    expect([pts(AoI), pts(withAllies(SM, [{ src, data: AoI }]))]).toEqual([90, 100]);
  });

  it("a Chapter's own card takes the place of the ordinary one only when it replaces it", () => {
    const names = (chapter?: string) => forChapter(SM, chapter).datasheets.map((d) => d.name);
    expect(names('BLACK TEMPLARS')).toContain('Black Templars Impulsor');
    expect(names('BLACK TEMPLARS')).not.toContain('Impulsor');
    expect(names('ULTRAMARINES')).toContain('Impulsor');
    // the Blood Angels have a Captain of their own and the ordinary one too
    expect(names('BLOOD ANGELS')).toEqual(expect.arrayContaining(['Captain', 'Blood Angels Captain']));
  });
});
