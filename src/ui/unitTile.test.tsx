// Two units of one name are told apart by the Enhancement on their tile (owner, 7 Dec 2026).
import fs from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createGame } from '../engine/game';
import { PRESETS } from './presets';
import { UnitTile } from './UnitTile';

const load = (id: string) => JSON.parse(fs.readFileSync(`public/data/factions/${id}.json`, 'utf8'));

describe('unit tile', () => {
  it('shows the name, what is left of the unit, and its Enhancement', () => {
    const s = createGame({ lists: [PRESETS.SM, PRESETS.ORK], factions: [load('SM'), load('ORK')], names: ['You', 'Bot'], seed: 2 });
    const u = s.units.find((x) => x.owner === 0 && x.models.length > 2 && !x.enhancements?.length)!;
    const text = (html: string) => html.replace(/<[^>]+>/g, '|');
    const plain = text(renderToStaticMarkup(<UnitTile u={u} onClick={() => {}} />));
    expect(plain).toContain(`${u.models.length} of ${u.startingStrength}|`);
    u.models[0].dead = true;
    u.enhancements = [{ name: 'Adept of the Codex' }] as typeof u.enhancements;
    expect(text(renderToStaticMarkup(<UnitTile u={u} onClick={() => {}} />))).toContain(`${u.models.length - 1} of ${u.startingStrength}, Adept of the Codex`);
    expect(text(renderToStaticMarkup(<UnitTile u={u} tag="Reserves" onClick={() => {}} />))).toContain('Reserves, Adept of the Codex');
  });
});
