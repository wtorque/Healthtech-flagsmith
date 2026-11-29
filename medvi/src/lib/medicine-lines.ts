/** Each line is one medicine name; the prefix lets the brand list be searched for it. */
export const asPrescriptionLines = (names: string[]) => names.map((n) => `Tab. ${n}`).join('\n');
export const namesFrom = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 20);
