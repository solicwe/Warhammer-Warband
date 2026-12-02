// The official layouts are point-symmetric about the centre of the 44" x 60" board (turn the table half way round and
// it looks the same), but the terrain is traced from pictures, one half at a time, so the two plates of a pair came
// out up to half an area apart. This makes every pair exact: the bigger trace of the two (one is more often cut short
// than too long) is kept and the other plate becomes its point reflection, outline, walls and obstacles.
// Run after scripts/extract-layouts-v2.py:   node scripts/symmetrize-layouts.mjs [data/layouts.json]
import fs from 'node:fs';

const FILE = process.argv[2] ?? 'data/layouts.json';
const W = 44, H = 60;
const r2 = (v) => Math.round(v * 100) / 100;

const area = (p) => Math.abs(p.reduce((t, q, i) => t + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0)) / 2;
const centroid = (p) => {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  return [cx / (3 * a), cy / (3 * a)];
};
const flipPt = ([x, y]) => [r2(W - x), r2(H - y)];
const flipSeg = ([x0, y0, x1, y1]) => [r2(W - x0), r2(H - y0), r2(W - x1), r2(H - y1)];

const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
let pairs = 0, changed = 0;
for (const l of doc.layouts) {
  const T = l.terrain;
  const C = T.map((t) => centroid(t.poly));
  const mate = T.map((_, i) => {
    let best = -1, bd = Infinity;
    T.forEach((__, j) => {
      const d = Math.hypot(C[j][0] - (W - C[i][0]), C[j][1] - (H - C[i][1]));
      if (d < bd) { bd = d; best = j; }
    });
    return bd < 2 ? best : -1;
  });
  T.forEach((t, i) => {
    const j = mate[i];
    if (j < 0 || j === i || mate[j] !== i || j < i) return; // each mutual pair once
    pairs++;
    const [m, s] = area(T[j].poly) > area(t.poly) + 0.05 ? [j, i] : [i, j]; // master, slave
    const before = JSON.stringify(T[s]);
    T[s] = { ...T[s], poly: T[m].poly.map(flipPt), walls: T[m].walls.map(flipSeg), obstacles: T[m].obstacles.map(flipSeg) };
    if (JSON.stringify(T[s]) !== before) changed++;
  });
  const unpaired = T.filter((_, i) => mate[i] < 0 || mate[i] === i || mate[mate[i]] !== i).length;
  if (unpaired) console.error(`${l.id}: ${unpaired} plate(s) without a mirror, left as traced`);
}
// The edge a side deploys from must be an edge its zone really lies along (the trace read "right" for Hammer and Anvil, whose zones are the
// top and bottom bands, and the preview then drew the depth arrows on the wrong sides). A declared edge that the zone touches for less than
// 20" is replaced by the edge it touches most.
const along = (z, edge) => {
  let len = 0;
  for (let i = 0; i < z.length; i++) {
    const [x0, y0] = z[i], [x1, y1] = z[(i + 1) % z.length];
    if (edge === 'top' && y0 === 0 && y1 === 0) len += Math.abs(x1 - x0);
    if (edge === 'bottom' && y0 === H && y1 === H) len += Math.abs(x1 - x0);
    if (edge === 'left' && x0 === 0 && x1 === 0) len += Math.abs(y1 - y0);
    if (edge === 'right' && x0 === W && x1 === W) len += Math.abs(y1 - y0);
  }
  return len;
};
let edgesFixed = 0;
for (const l of doc.layouts) {
  for (const [who, key] of [['attacker', 'attackerEdge'], ['defender', 'defenderEdge']]) {
    if (along(l.zones[who], l[key]) >= 20) continue;
    const best = ['top', 'bottom', 'left', 'right'].reduce((a, e) => (along(l.zones[who], e) > along(l.zones[who], a) ? e : a));
    if (along(l.zones[who], best) >= 20) { l[key] = best; edgesFixed++; }
  }
}
doc._comment = doc._comment.replace(/ Every pair of plates is an exact point reflection.*$/, '') + ' Every pair of plates is an exact point reflection of each other (scripts/symmetrize-layouts.mjs, run after the trace).';
fs.writeFileSync(FILE, JSON.stringify(doc));
console.log(`${pairs} pairs, ${changed} plates made exact, ${edgesFixed} deployment edges corrected`);
