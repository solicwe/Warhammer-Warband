/** "1 unit", "3 units" */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
