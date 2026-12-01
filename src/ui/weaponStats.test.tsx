import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WeaponFireModePanel, effectiveStats } from './WeaponFireModePanel';
import type { Pool, WeaponData, WeaponProfileData } from '../engine/types';

const profile: WeaponProfileData = { name: 'Focused Witchfire', range: 18, A: '2D6', skill: null, S: 6, AP: -2, D: '1', abilities: ['hazardous', 'psychic', 'torrent'] };
const weapon: WeaponData = { name: 'Witchfire', profiles: [profile] };
const pool = (over: Partial<Pool>) => ({ weapon: 'Witchfire', profile, ap: -2, damage: '1', effS: 6, ...over } as Pool);

describe('weapon card shows what the rules changed', () => {
  it('nothing changed: no colour, no struck value', () => {
    expect(effectiveStats(profile, [pool({})], 'Witchfire')).toEqual({});
    expect(renderToStaticMarkup(<WeaponFireModePanel hasCQ={false} smode="fight" firedAny={false} useCQ={false} nonCqWeapons={new Map()} cqWeapons={new Map()} multi={[]} plain={[weapon]} pools={[pool({})]} profileChoices={{}} onSelectCQ={() => {}} onSelectProfile={() => {}} />)).not.toContain('<s ');
  });
  it('+1 Damage: green new value with the printed one struck through', () => {
    expect(effectiveStats(profile, [pool({ damage: '2' })], 'Witchfire')).toEqual({ D: '2' });
    const html = renderToStaticMarkup(<WeaponFireModePanel hasCQ={false} smode="fight" firedAny={false} useCQ={false} nonCqWeapons={new Map()} cqWeapons={new Map()} multi={[]} plain={[weapon]} pools={[pool({ damage: '2' })]} profileChoices={{}} onSelectCQ={() => {}} onSelectProfile={() => {}} />);
    expect(html).toContain('color:#4ADE80');
    expect(html).toMatch(/<s [^>]*>1<\/s>/);
    expect(html).toContain('printed 1');
  });
  it('worse AP and Strength show in red, better in green', () => {
    expect(effectiveStats(profile, [pool({ ap: -1, effS: 5 })], 'Witchfire')).toEqual({ AP: '-1', S: '5' });
    const html = renderToStaticMarkup(<WeaponFireModePanel hasCQ={false} smode="fight" firedAny={false} useCQ={false} nonCqWeapons={new Map()} cqWeapons={new Map()} multi={[]} plain={[weapon]} pools={[pool({ ap: -3, effS: 5 })]} profileChoices={{}} onSelectCQ={() => {}} onSelectProfile={() => {}} />);
    expect(html).toContain('color:#4ADE80'); // AP -3 is better than -2
    expect(html).toContain('color:#F87171'); // S 5 is worse than 6
  });
  it('+1 WS: 3+ in green with the printed 4+ struck through (owner, 1 Dec 2026: the buff did not show on the card)', () => {
    const melee: WeaponProfileData = { name: 'Power claw', range: 'Melee', A: '3', skill: 4, S: 10, AP: -2, D: '2', abilities: [] };
    const w: WeaponData = { name: 'Power claw', profiles: [melee] };
    const p = { weapon: 'Power claw', profile: melee, ap: -2, damage: '2', effS: 10, skill: 3 } as Pool;
    expect(effectiveStats(melee, [p], 'Power claw')).toEqual({ skill: '3+' });
    const html = renderToStaticMarkup(<WeaponFireModePanel hasCQ={false} smode="fight" firedAny={false} useCQ={false} nonCqWeapons={new Map()} cqWeapons={new Map()} multi={[]} plain={[w]} pools={[p]} profileChoices={{}} onSelectCQ={() => {}} onSelectProfile={() => {}} />);
    expect(html).toContain('color:#4ADE80');
    expect(html).toMatch(/<s [^>]*>4\+<\/s>/);
    expect(effectiveStats(melee, [{ ...p, skill: 5 } as Pool], 'Power claw')).toEqual({ skill: '5+' });
  });
});
