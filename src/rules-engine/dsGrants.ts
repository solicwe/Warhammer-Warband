// Which Enhancements give Deep Strike: read from the same ability tables the game plays by (data/abilities/*.json), so the
// army builder and the battle agree. 'unit' = every model of the bearer's unit (and of the unit it leads) has it;
// 'model' = the bearer only, the rest of an attached unit still needs it on its own datasheet.
type Rule = { effects?: { deepStrike?: boolean; scope?: string }[] };
const books = import.meta.glob('../../data/abilities/*.json', { eager: true, import: 'default' }) as Record<string, Record<string, Rule>>;

const GRANT = new Map<string, 'unit' | 'model'>();
for (const book of Object.values(books)) {
  for (const [name, rule] of Object.entries(book)) {
    const es = (rule?.effects ?? []).filter((e) => e.deepStrike);
    if (!es.length) continue;
    const kind = es.every((e) => e.scope === 'model') ? 'model' : 'unit';
    // the same name in two books (Beacon Angelis): the wider grant stands
    if (GRANT.get(name) !== 'unit') GRANT.set(name, kind);
  }
}

/** What this Enhancement does for Deep Strike, or null when nothing. */
export const enhancementDeepStrike = (name?: string): 'unit' | 'model' | null => (name ? GRANT.get(name) ?? null : null);
