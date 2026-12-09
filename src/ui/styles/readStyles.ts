// For tests that read the stylesheet: every file of src/ui/styles in the order index.css imports them.
import fs from 'node:fs';

export function readStyles(): string {
  const dir = 'src/ui/styles';
  const names = [...fs.readFileSync(`${dir}/index.css`, 'utf8').matchAll(/@import '\.\/([^']+)'/g)].map((m) => m[1]);
  return names.map((n) => fs.readFileSync(`${dir}/${n}`, 'utf8')).join('\n');
}
