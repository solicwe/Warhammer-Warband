// The pages of the builder drawn whole: what the roster groups and opens, and every datasheet of the game with its menu.
import fs from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { allySources, withAllies } from '../../engine/allies';
import type { ArmyList, ArmyUnitEntry, FactionData } from '../../engine/types';
import { AddSheet } from './AddSheet';
import { armyOf } from './army';
import { DetachmentSheet } from './DetachmentSheet';
import { sizesOf } from './joins';
import { Points } from './parts';
import { Roster } from './Roster';
import { RulesPage } from './RulesPage';
import { UnitMenu } from './UnitMenu';
import { UnitPanel } from './UnitPanel';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
const none = () => {};
const army = (faction: FactionData, units: ArmyUnitEntry[], extra: Partial<ArmyList> = {}) =>
  armyOf({ name: 'Test', factionId: faction.id, battleSize: 'incursion', detachments: [], units, ...extra }, faction, none);
const unit = (uid: string, datasheet: string, models: number, x: Partial<ArmyUnitEntry> = {}): ArmyUnitEntry => ({ uid, datasheet, models, pts: 100, ...x });
/** the words on the page, one part per line */
const text = (html: string) => html.replace(/<[^>]+>/g, '\n').split('\n').map((x) => x.trim()).filter(Boolean);

describe('the roster', () => {
  const SM = load('SM');
  const roster = (units: ArmyUnitEntry[], extra?: Partial<ArmyList>, props?: { open?: string; beside?: boolean }) =>
    renderToStaticMarkup(<Roster a={army(SM, units, extra)} open="" names={[]} onUnit={none} onMenu={none} onAdd={none} onRules={none} onDetachments={none} {...props} />);
  /** the names on each card of the list */
  const cards = (html: string) => html.split('<div class="list">').slice(2).map((c) => [...c.matchAll(/<span class="row-text"><b>([^<]+)<\/b>/g)].map((m) => m[1]));
  /** the row, the dots and the datasheets in the order they stand */
  const order = (html: string) => [...html.matchAll(/<span class="row-text"><b>([^<]+)<\/b>|aria-label="([^"]+: more)"|class="ds-sheet/g)].map((m) => m[1] ?? m[2] ?? 'datasheet');

  it('a squad stands on one card with its Leader, a transport with the units that start in it', () => {
    const html = roster([
      unit('i', 'Impulsor', 1), unit('s', 'Intercessor Squad', 5, { embarkIn: 'i' }), unit('c', 'Captain', 1, { attachTo: 's', warlord: true }), unit('e', 'Eliminator Squad', 3), unit('l', 'Lieutenant', 1),
    ], { detachments: ['Gladius Task Force'] });
    expect(cards(html)).toContainEqual(['Impulsor', 'Captain', 'Intercessor Squad']);
    expect(cards(html)).toContainEqual(['Lieutenant']); expect(cards(html)).toContainEqual(['Eliminator Squad']);
    expect(text(html).some((x) => /^Warlord, Leader/.test(x))).toBe(true);
    expect(text(html).some((x) => /^Carries 6 of 7/.test(x))).toBe(true);
  });

  it('a split unit is two rows with their numbers, priced once', () => {
    const html = roster([unit('s', 'Intercessor Squad', 10, { split: true })]);
    expect(cards(html).flat()).toEqual(['Intercessor Squad 1', 'Intercessor Squad 2']);
    expect(text(html)).toContain('in 1');
  });

  it('a unit that is not in the book is named as such', () => {
    expect(text(roster([unit('x', 'Some Old Unit', 5)])).some((x) => x === 'not in 11th edition')).toBe(true);
  });

  it('a unit opens right under its own row; where the screen has room, beside the list', () => {
    const units = [unit('c', 'Captain', 1, { attachTo: 's' }), unit('s', 'Intercessor Squad', 5), unit('e', 'Eliminator Squad', 3)];
    const rows = ['Captain', 'Captain: more', 'Intercessor Squad', 'Intercessor Squad: more', 'Eliminator Squad', 'Eliminator Squad: more'];
    expect(order(roster(units)).filter((x) => rows.includes(x))).toEqual(rows);
    const open = order(roster(units, undefined, { open: 's' })).filter((x) => rows.includes(x) || x === 'datasheet');
    expect(open).toEqual([...rows.slice(0, 4), 'datasheet', ...rows.slice(4)]);
    expect(roster(units, undefined, { open: 's', beside: true })).not.toContain('ds-sheet');
  });
});

describe('the points', () => {
  const units = [unit('l', 'Legionaries', 5), unit('b', 'Bloodletters', 10)];
  const points = (limits?: boolean) => text(renderToStaticMarkup(<Points a={army(withAllies(load('CSM'), allySources('CSM').map((src) => ({ src, data: load(src.id) }))), units, { battleSize: 'strike-force' })} limits={limits} />)).join(' ');
  it('of allies with a limit of their own stand under those of the army; while allies are added, the limits nothing counts against too', () => {
    expect(points()).toBe('200 / 2000 Daemons 100 / 500');
    expect(points(true)).toBe('200 / 2000 Daemons 100 / 500 Cult 0 / 500');
  });
});

describe('the menu of a unit', () => {
  const SM = load('SM');
  const units = [
    unit('i', 'Impulsor', 1), unit('s', 'Intercessor Squad', 5, { embarkIn: 'i' }), unit('c', 'Captain', 1, { attachTo: 's', warlord: true }), unit('l', 'Lieutenant', 1), unit('t', 'Terminator Squad', 5),
  ];
  const a = army(SM, units);
  const menu = (uid: string) => text(renderToStaticMarkup(<UnitMenu a={a} u={a.unit(uid)!} at={{} as DOMRect} onOpen={none} onDelete={none} onClose={none} />)).slice(1);

  it('has the sizes with their prices, who stands with the unit, its transport, and copy and delete', () => {
    const names = menu('s').filter((x) => !/^\d+$/.test(x));
    expect(names).toEqual(['5 models', '10 models', 'Leader', 'Captain', 'Add Support', 'Change transport', 'Impulsor', 'Duplicate', 'Delete']);
  });
  it('a Character has its squad, what else the squad can take, and Warlord', () => {
    expect(menu('c')).toEqual(['Change squad', 'Intercessor Squad', 'Add Support', 'to Intercessor Squad', 'Change transport', 'Impulsor', 'Warlord', 'Duplicate', 'Delete']);
    expect(menu('l')).toEqual(['Add Squad', 'Embark', 'Strategic Reserves', 'Warlord', 'Duplicate', 'Delete']);
  });
  it('a transport says what it carries; a unit that can Deep Strike starts in Reserves with it', () => {
    expect(menu('i').slice(0, 2)).toEqual(['Carries 6 of 7', 'Intercessor Squad']);
    expect(menu('t')).toContain('Deep Strike');
  });
});

const ids = fs.readdirSync('public/data/factions').filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
it.each(ids)('%s: every datasheet opens and has its menu, every section and Detachment its sheet', (id) => {
  const F = load(id), dets = F.detachments.map((d) => d.name);
  for (const d of F.datasheets.filter((x) => sizesOf(x).length)) {
    const u = unit('u', d.name, sizesOf(d)[0].models), a = army(F, [u], { subfaction: d.subfaction, detachments: dets.slice(0, 1) });
    expect(renderToStaticMarkup(<UnitPanel a={a} u={u} names={[]} />), d.name).toContain('ds-sheet');
    expect(renderToStaticMarkup(<UnitMenu a={a} u={u} at={{} as DOMRect} onOpen={none} onDelete={none} onClose={none} />), d.name).toContain('Delete');
  }
  const a = army(F, [], { detachments: dets });
  for (const section of ['characters', 'battleline', 'others', 'transports', 'allies'] as const) expect(renderToStaticMarkup(<AddSheet a={a} section={section} onSection={none} onClose={none} />)).toContain('Add units');
  expect(renderToStaticMarkup(<RulesPage a={a} names={[]} onOpen={none} />)).toContain('Army rules');
  expect(renderToStaticMarkup(<DetachmentSheet a={a} names={[]} onClose={none} />)).toContain('role="dialog"');
});
