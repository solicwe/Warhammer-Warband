// Cyclops Demolition Vehicle (Astra Militarum, Genestealer Cults): Demolition Charges. Each time the Cyclops or an enemy
// unit ends a move, if the Cyclops is within 3" of an enemy unit, it picks one, is destroyed without its Deadly Demise, and
// rolls one D6: 2-5 the enemy unit takes D3 mortal wounds, 6 it takes D6 mortal wounds.
import { applyMortalWounds, killModel } from '../engine/attack';
import { d6, rollExpr } from '../engine/dice';
import { askPick, onPick } from '../engine/picks';
import { alive, boardUnits, log, onBoard, other, unitById, unitDistance } from '../engine/state';
import type { GameState, UnitState } from '../engine/types';

const wounds = (u: UnitState) => alive(u).reduce((n, m) => n + m.wounds, 0);

export function demolitionCharges(s: GameState, mover: UnitState) {
  for (const c of s.units.filter((x) => onBoard(x) && alive(x).length && x.abilities.some((a) => a.name === 'Demolition Charges'))) {
    if (c.id !== mover.id && mover.owner === c.owner) continue; // only the Cyclops's own move, or an enemy's
    const foes = boardUnits(s, other(c.owner)).filter((e) => unitDistance(c, e) <= 3 + 1e-6);
    askPick(s, { rule: 'Demolition Charges', player: c.owner, by: c.id, text: 'The Cyclops is destroyed: D3 mortal wounds on a 2-5, D6 on a 6', of: 'unit', ids: [...foes].sort((a, b) => wounds(b) - wounds(a)).map((e) => e.id) });
  }
}
onPick('Demolition Charges', (s, [id], { by }) => {
  const c = unitById(s, by!), target = unitById(s, id);
  if (!alive(c).length) return;
  const keep = c.core.deadlyDemise;
  c.core.deadlyDemise = undefined; // "instead of rolling for its Deadly Demise ability"
  for (const m of alive(c)) killModel(s, c, m);
  c.core.deadlyDemise = keep;
  const r = d6(s);
  const n = r >= 6 ? rollExpr(s, 'D6').total : r >= 2 ? rollExpr(s, 'D3').total : 0;
  log(s, `Demolition Charges: ${c.name} is destroyed; D6 ${r}, ${target.name} suffers ${n} mortal wound(s)`, 'roll', c.owner);
  if (n) applyMortalWounds(s, target, n, 'Demolition Charges');
});
