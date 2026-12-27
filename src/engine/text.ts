/** "1 unit", "3 units" */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "Orks' turn", "Votann's turn" */
export const whose = (name: string) => `${name}'${/s$/i.test(name) ? '' : 's'}`;
