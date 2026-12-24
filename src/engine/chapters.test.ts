// What a Space Marine army of one Chapter may take, and what its own cards do in play.
import { describe, expect, it } from 'vitest';
import { answerReaction, answerWithAct, applyDetachmentStratagem, stratagemBlock } from '../rules-engine/stratagems';
import { freeDiceNow, unitSelected } from '../rules-engine/activations';
import { cond, modelDefence, ocOf, unitFlags } from '../rules-engine/effects';
import { enhancementOptions, forChapter, validateList } from './army';
import { buildShootPools, finishAttack, killModel, resolveAll, rollHits, startAttack, stepAttack } from './attack';
import { beginMove, declareCharge, embarkUnit, endPhase } from './game';
import { alive, unitById, unitDistance } from './state';
import { asked, card, game, load, ORKS, put, type Side } from './testGame';
import type { ArmyList, ArmyUnitEntry, GameState } from './types';

const SM = load('SM'), size = { points: 2000, dp: 3, unitLimit: 3, enhancements: 3 };
type Row = [string, number, Partial<ArmyUnitEntry>?];
const army = (subfaction: string | undefined, det: string, units: Row[]): ArmyList => ({
  name: 't', factionId: 'SM', subfaction, battleSize: 'strike', detachments: [det], units: units.map(([datasheet, models, more], i) => ({ uid: `x${i}`, datasheet, models, pts: 100, ...more })),
} as ArmyList);
/** The errors that speak of one of the units, the detachment or allies (not of points or an absent Warlord). */
const errors = (l: ArmyList, about: RegExp) => validateList(l, forChapter(SM, l.subfaction), size).filter((e) => about.test(e));
const names = (chapter: string) => { const f = forChapter(SM, chapter); return { units: f.datasheets.map((d) => d.name), dets: f.detachments.map((d) => d.name) }; };

describe('what a Chapter may take', () => {
  it('Black Templars have no Librarians, the Deathwatch no Scouts, Space Wolves no Apothecaries', () => {
    const none = (chapter: string, what: RegExp) => names(chapter).units.filter((n) => what.test(n) && !SM.datasheets.find((d) => d.name === n)!.subfaction);
    expect([none('BLACK TEMPLARS', /^Librarian/), none('DEATHWATCH', /^(Scout|Terminator)/), none('SPACE WOLVES', /^Apothecary/)]).toEqual([[], [], []]);
    expect(none('ULTRAMARINES', /^(Librarian|Scout|Apothecary)/).length).toBeGreaterThan(4);
    expect(errors(army('BLACK TEMPLARS', 'Gladius Task Force', [['Librarian', 1]]), /^Librarian/)).toEqual(['Librarian: not for Black Templars, or not in 11th edition — remove it from the army']);
  });

  it('Deathwatch Support is for every other Chapter: one Kill Team and one Character, never the Warlord, with that Detachment’s Enhancement only', () => {
    expect([names('DEATHWATCH'), names('ULTRAMARINES')].map((x) => x.dets.includes('Deathwatch Support'))).toEqual([false, true]);
    const ultra = (units: Row[], det = 'Deathwatch Support') => errors(army('ULTRAMARINES', det, [['Captain', 1, { warlord: true }], ...units]), /Deathwatch|Watch Master|Kill Team/);
    expect(ultra([['Fortis Kill Team', 10], ['Watch Master', 1]])).toEqual([]);
    expect(ultra([['Fortis Kill Team', 10], ['Indomitor Kill Team', 10]])).toEqual(['Deathwatch Kill Team: 2 units, at most 1 per army']);
    expect(ultra([['Fortis Kill Team', 10]], 'Gladius Task Force')).toHaveLength(1);
    expect(errors(army('ULTRAMARINES', 'Deathwatch Support', [['Watch Master', 1, { warlord: true }]]), /Warlord/)).toEqual(['Watch Master is an allied unit and cannot be your Warlord']);
    const l = army('ULTRAMARINES', 'Deathwatch Support', [['Watch Master', 1]]);
    l.detachments.push('Gladius Task Force');
    const own = SM.detachments.find((d) => d.name === 'Deathwatch Support')!.enhancements.map((e) => e.name);
    expect(enhancementOptions(l, SM, l.units[0]).every((e) => own.includes(e.name))).toBe(true);
  });

  it('a Deathwatch army takes as many Kill Teams as any other unit', () => {
    expect(errors(army('DEATHWATCH', 'Black Spear Task Force', [['Watch Master', 1, { warlord: true }], ['Fortis Kill Team', 10], ['Fortis Kill Team', 10], ['Indomitor Kill Team', 10]]), /Kill Team|Watch Master/)).toEqual([]);
  });
});

const at = (a: Side, b: Side = ORKS, dy = 14): GameState => {
  const s = game(a, b);
  for (const u of s.units) put(s, u.id, { x: 10 + +u.id.slice(4) * 13, y: u.owner ? 20 + dy : 20 });
  s.phase = 'shooting';
  return s;
};
const said = (s: GameState, re: RegExp) => s.log.some((l) => re.test(l.text));
const play = (s: GameState, name: string, id: string, p: 0 | 1 = 0, use: Parameters<typeof applyDetachmentStratagem>[4] = {}) => applyDetachmentStratagem(s, p, card(s, p, name), id, use);

describe('the cards of the Chapters', () => {
  it('Gunship Extraction: TERMINATOR units only', () => {
    const s = at({ id: 'SM', det: 'Terminator Storm Force', units: [['Terminator Squad', 5], ['Intercessor Squad', 5]] });
    s.phase = 'fight'; s.active = 1;
    endPhase(s);
    expect(asked(s).find((o) => o.name === 'GUNSHIP EXTRACTION')?.units).toEqual(['p0-x0']);
  });

  it('Unto the Burning Skies: the Sanguinor also when engaged, a Jump Pack unit only when not', () => {
    const s = at({ id: 'SM', det: 'Angelic Inheritors', units: [['The Sanguinor', 1], ['Assault Intercessors With Jump Packs', 5], ['Assault Intercessors With Jump Packs', 5]] }, { id: 'ORK', units: [['Boyz', 10], ['Boyz', 10]] });
    for (const [mine, foe] of [['p0-x0', 'p1-x0'], ['p0-x1', 'p1-x1']]) {
      const a = unitById(s, mine), b = unitById(s, foe), dy = unitDistance(a, b) - 1;
      for (const m of b.models) m.y -= dy;
    }
    const why = (id: string) => stratagemBlock(s, 0, card(s, 0, 'UNTO THE BURNING SKIES'), unitById(s, id));
    s.phase = 'fight'; s.active = 1;
    endPhase(s);
    expect(asked(s).find((o) => o.name === 'UNTO THE BURNING SKIES')?.units.sort(), why('p0-x1') ?? '').toEqual(['p0-x0', 'p0-x2']);
  });

  it('Evasive Repositioning: the unit does not get into a transport for the rest of the turn; Lysander is always entrenched', () => {
    const s = at({ id: 'SM', det: 'Ceramite Sentinels', units: [['Intercessor Squad', 5], ['Rhino', 1], ['Darnath Lysander', 1]] });
    const u = unitById(s, 'p0-x0'), rhino = unitById(s, 'p0-x1');
    s.active = 1;
    expect(cond('entrenched', { s, A: unitById(s, 'p0-x2'), holder: unitById(s, 'p0-x2') })).toBe(true);
    play(s, 'EVASIVE REPOSITIONING', u.id, 0, { ctx: { unitId: 'p1-x0' } });
    expect(unitFlags(s, u).noEmbark).toBeTruthy();
    embarkUnit(s, u, rhino);
    expect(u.status).toBe('board');
  });

  it('Dread Crusaders: asked when the enemy picks its charge targets, for a unit it picked', () => {
    const s = at({ id: 'SM', det: 'Vow-sworn Crusaders', units: [['Intercessor Squad', 5], ['Hellblaster Squad', 5]] }, ORKS, 9);
    s.phase = 'charge'; s.active = 1;
    declareCharge(s, unitById(s, 'p1-x0'));
    const offer = asked(s).find((o) => o.name === 'DREAD CRUSADERS');
    expect(offer?.units).toContain('p0-x0');
    const id = card(s, 0, 'DREAD CRUSADERS').id;
    answerReaction(s, id, 'p0-x0');
    expect(said(s, /Boyz.*[Bb]attle-shock/)).toBe(true);
  });

  it('Medusa’s Wrath: one re-roll of a hit or a wound, or one of each with Caanok Var near', () => {
    const dice = (near: boolean) => {
      const s = at({ id: 'SM', det: 'Medusa\'s Wrath', units: [['Intercessor Squad', 5], ['Caanok Var', 1]] });
      put(s, 'p0-x1', near ? { x: 16, y: 20 } : { x: 40, y: 56 });
      unitSelected(s, unitById(s, 'p0-x0'), 'shoot');
      startAttack(s, 'shoot', 'p0-x0', 'p1-x0', buildShootPools(s, 'p0-x0', 'p1-x0', { mode: 'normal' }).pools);
      const free = freeDiceNow(s);
      expect(free.map((d) => d.stage)).toEqual(['hit', 'wound']);
      return new Set(free.map((d) => d.bag)).size; // two buttons of one bag are one die
    };
    expect([dice(false), dice(true)]).toEqual([1, 2]);
  });
});

describe('the abilities of the Chapters', () => {
  const shift = (s: GameState, id: string, to: string, gap: number) => { // the unit moves straight up until it stands `gap` from the other
    const u = unitById(s, id), dy = unitDistance(unitById(s, to), u) - gap;
    for (const m of u.models) m.y -= dy;
  };
  const questions = (s: GameState) => (s.window?.kind === 'stratReaction' ? (s.window.acts ?? []).map((a) => a.key.replace(/#.*/, '')) : []);

  it('Black Rage: no Fall Back and no Objective Control, unless a Chaplain or a Blood Angels CHARACTER is near', () => {
    const s = at({ id: 'SM', units: [['Death Company Marines', 5], ['Chaplain', 1]] }, ORKS, 6), u = unitById(s, 'p0-x0');
    shift(s, 'p1-x0', 'p0-x0', 1);
    s.phase = 'movement';
    const free = () => [beginMove(structuredClone(s), structuredClone(u), 'fallback'), ocOf(s, u)(u.models[0]) > 0];
    put(s, 'p0-x1', { x: 40, y: 56 });
    expect(free()).toEqual([false, false]);
    put(s, 'p0-x1', { x: 14, y: 12 });
    expect(free()).toEqual([true, true]);
  });

  it('Driven by Fury: a surge move for being hit, also when no wound was lost', () => {
    const s = at({ id: 'SM', units: [['Death Company Dreadnought', 1]] });
    s.active = 1;
    startAttack(s, 'shoot', 'p1-x0', 'p0-x0', buildShootPools(s, 'p1-x0', 'p0-x0', { mode: 'normal' }).pools);
    const lost = unitById(s, 'p0-x0').models[0].wounds;
    rollHits(s);
    for (const p of s.attack!.pools) p.hits.forEach((d, i) => { d.o = i ? 'miss' : 'hit'; });
    while (s.attack && s.attack.stage !== 'done') { for (const p of s.attack.pools) p.wounds?.forEach((d) => { d.o = 'fail'; }); stepAttack(s); }
    finishAttack(s);
    expect(unitById(s, 'p0-x0').models[0].wounds).toBe(lost);
    expect(s.window?.kind).toBe('abilityMove');
  });

  it('Transfixing Gaze: asked at the start of the enemy Movement phase while an enemy unit it can hold is near', () => {
    const ask = (gap: number) => {
      const s = at({ id: 'SM', units: [['Chief Librarian Mephiston', 1]] }, ORKS, 9);
      shift(s, 'p1-x0', 'p0-x0', gap);
      s.active = 1; s.phase = 'command';
      for (let i = 0; i < 6 && s.phase === 'command'; i++) { s.window = null; endPhase(s); }
      return { s, q: questions(s) };
    };
    expect(ask(9).q).toEqual([]);
    const { s, q } = ask(1);
    expect(q).toEqual(['Transfixing Gaze (psychic level 2)']);
    expect(answerWithAct(s, 'p0-x0', 'Transfixing Gaze (psychic level 2)#0')).toBeNull();
    expect(unitFlags(s, unitById(s, 'p1-x0')).fallBackLdTest).toBeTruthy();
  });

  it('Adept of the Omnissiah: Feel No Pain 5+ for the attacked Vehicle, once per battle round for the whole army', () => {
    const s = at({ id: 'SM', det: 'Medusa\'s Wrath', units: [['Redemptor Dreadnought', 1], ['Techmarine', 1]], enh: { 1: 'Adept of the Omnissiah' } }, { id: 'ORK', units: [['Boyz', 10], ['Boyz', 10]] });
    put(s, 'p0-x1', { x: 14, y: 17 }); s.active = 1;
    const tank = unitById(s, 'p0-x0'), fnp = () => modelDefence(s, tank, tank.models[0], 'ranged', false, unitById(s, 'p1-x0')).fnp;
    const shoot = (id: string) => startAttack(s, 'shoot', id, 'p0-x0', buildShootPools(s, id, 'p0-x0', { mode: 'normal' }).pools);
    const plain = fnp();
    shoot('p1-x0');
    expect(questions(s)).toEqual(['Adept of the Omnissiah']);
    expect(answerWithAct(s, 'p0-x1', 'Adept of the Omnissiah#0', 'p0-x0')).toBeNull();
    expect([plain, fnp()]).toEqual([null, 5]);
    resolveAll(s); finishAttack(s);
    expect(fnp()).toBe(plain);
    s.window = null;
    shoot('p1-x1');
    expect(questions(s)).toEqual([]);
  });

  it('Death Begets Vengeance: the unit that destroyed a Death Company unit is easier to wound for the others, to the end of the battle', () => {
    const s = at({ id: 'SM', det: 'Wrath of the Doomed', units: [['Death Company Marines', 5], ['Death Company Marines', 5], ['Intercessor Squad', 5]] });
    put(s, 'p0-x1', { x: 28, y: 20 }); put(s, 'p0-x2', { x: 34, y: 20 });
    s.active = 1;
    startAttack(s, 'shoot', 'p1-x0', 'p0-x0', buildShootPools(s, 'p1-x0', 'p0-x0', { mode: 'normal' }).pools);
    for (const m of [...unitById(s, 'p0-x0').models]) killModel(s, unitById(s, 'p0-x0'), m, 'p1-x0');
    s.window = null; resolveAll(s); finishAttack(s);
    expect(asked(s)).toEqual([expect.objectContaining({ name: 'DEATH BEGETS VENGEANCE' })]);
    answerReaction(s, card(s, 0, 'DEATH BEGETS VENGEANCE').id, 'p0-x0');
    s.active = 0; s.turn += 3; s.phase = 'shooting';
    const wound = (id: string) => buildShootPools(s, id, 'p1-x0', { mode: 'normal' }).pools[0].woundMod;
    expect([wound('p0-x1'), wound('p0-x2')]).toEqual([1, 0]);
  });

  it('Artificer Armour gives a 2+ save, not one better than a 2+', () => {
    const sv = (unit: string) => { return game({ id: 'SM', det: 'Gladius Task Force', units: [[unit, 1]], enh: { 0: 'Artificer Armour' } }).units[0].models[0].profile.Sv; };
    expect([sv('Captain'), sv('Captain In Terminator Armour')]).toEqual([2, 2]);
  });

  it('an Apothecary brings destroyed models of its unit back', () => {
    const s = at({ id: 'SM', units: [['Intercessor Squad', 5], ['Apothecary', 1, { attachTo: 'x0' }]] }), u = unitById(s, 'p0-x0');
    killModel(s, u, u.models[0]); killModel(s, u, u.models[1]);
    s.active = 1; s.phase = 'fight';
    for (let i = 0; i < 12 && !said(s, /Narthecium/); i++) { s.window = null; endPhase(s); }
    expect(said(s, /Narthecium: .* heals [234] wounds/)).toBe(true);
    expect(alive(u).length).toBeGreaterThan(4);
  });

  it.each([['SM', 'Black Spear Task Force', 'Watch Master', 'The Thief of Secrets'], ['SM', 'Assault Brethren', 'Captain', 'Imperium\'s Sword'], ['AC', 'Guardians of the Throne', 'Shield-Captain', 'Emperor\'s Light'], ['AC', 'Emissaries Imperatus', 'Shield-Captain', 'Auriferous Orb']])('%s %s: %s carries %s', (id, det, unit, weapon) => {
    const s = game({ id, det, units: [[unit, 1]], enh: { 0: weapon } });
    expect(unitById(s, 'p0-x0').models[0].weapons.map((w) => w.name)).toContain(weapon);
  });
});
