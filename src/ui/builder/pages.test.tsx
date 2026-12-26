// The pages of the builder drawn whole: what the roster groups, and a page for every datasheet of the game.
import fs from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ArmyList, ArmyUnitEntry, FactionData } from '../../engine/types';
import { AddSheet } from './AddSheet';
import { armyOf } from './army';
import { DetachmentSheet } from './DetachmentSheet';
import { sizesOf } from './joins';
import { Roster } from './Roster';
import { RulesPage } from './RulesPage';
import { UnitPage } from './UnitPage';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8')) as FactionData;
const none = () => {};
const army = (faction: FactionData, units: ArmyUnitEntry[], extra: Partial<ArmyList> = {}) =>
  armyOf({ name: 'Test', factionId: faction.id, battleSize: 'incursion', detachments: [], units, ...extra }, faction, none);
const unit = (uid: string, datasheet: string, models: number, x: Partial<ArmyUnitEntry> = {}): ArmyUnitEntry => ({ uid, datasheet, models, pts: 100, ...x });
/** the words on the page, one part per line */
const text = (html: string) => html.replace(/<[^>]+>/g, '\n').split('\n').map((x) => x.trim()).filter(Boolean);

describe('the roster', () => {
  const SM = load('SM');
  const roster = (units: ArmyUnitEntry[], extra?: Partial<ArmyList>) =>
    renderToStaticMarkup(<Roster a={army(SM, units, extra)} onUnit={none} onAdd={none} onRules={none} onDetachments={none} />);
  /** the names on each card of the list */
  const cards = (html: string) => html.split('<div class="list">').slice(2).map((c) => [...c.matchAll(/<span class="row-text"><b>([^<]+)<\/b>/g)].map((m) => m[1]));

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
});

const ids = fs.readdirSync('public/data/factions').filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
it.each(ids)('%s: every datasheet has its page, every section and Detachment its sheet', (id) => {
  const F = load(id), dets = F.detachments.map((d) => d.name);
  for (const d of F.datasheets.filter((x) => sizesOf(x).length)) {
    const u = unit('u', d.name, sizesOf(d)[0].models), a = army(F, [u], { subfaction: d.subfaction, detachments: dets.slice(0, 1) });
    const html = renderToStaticMarkup(<UnitPage a={a} u={u} names={[]} tab="options" onTab={none} onBack={none} onUnit={none} onOpen={none} />);
    expect(html, d.name).toContain('ds-sheet');
  }
  const a = army(F, [], { detachments: dets });
  for (const section of ['characters', 'battleline', 'others', 'transports', 'allies'] as const) expect(renderToStaticMarkup(<AddSheet a={a} section={section} onSection={none} onClose={none} />)).toContain('Add units');
  expect(renderToStaticMarkup(<RulesPage a={a} names={[]} onOpen={none} />)).toContain('Army rules');
  expect(renderToStaticMarkup(<DetachmentSheet a={a} names={[]} onClose={none} />)).toContain('role="dialog"');
});
