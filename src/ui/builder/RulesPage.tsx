// The army's own page: its name, faction, size and Detachments, the rules it fights by, and what can be done with the list.
import { useState } from 'react';
import { RULES } from '../../engine/config';
import { emblemKey } from '../Emblem';
import { InputRow, NavHead, PickRow, Row, useSure } from '../kit';
import { PHOTO_EDIT, setPortrait } from '../portraits';
import { armyText, type Army } from './army';
import { Points, words, type Opened } from './parts';
import { ArmyRules } from './Rules';

export function RulesPage({ a, names, onBack, onOpen, onDelete }: { a: Army; names: string[]; onBack?: () => void; onOpen: (o: Opened) => void; onDelete?: () => void }) {
  const { list, faction, subs } = a, [said, setSaid] = useState('');
  const [sureEmpty, empty] = useSure(() => a.set({ units: [], detachments: [] })), [sureDelete, remove] = useSure(() => onDelete?.());
  return (
    <>
      <NavHead title="Army rules" onBack={onBack}><Points a={a} /></NavHead>
      <main className="screen">
        <div className="list">
          <InputRow label="Name" value={list.name} placeholder="Army name" onChange={(e) => a.set({ name: e.target.value })} />
          <Row title="Faction" sub={words(faction.name, subs && (a.subName(list.subfaction) || `no ${subs.label}`))} next onClick={() => onOpen({ kind: 'faction' })} />
          <PickRow label="Battle size" value={list.battleSize} options={RULES.battleSizes.map((b) => [b.id, `${b.name}, ${b.points}`] as const)} onPick={(battleSize) => a.set({ battleSize })} />
          {faction.detachments.length > 0 && <Row title={a.dets.length > 1 ? 'Detachments' : 'Detachment'} sub={list.detachments.join(', ') || 'None chosen'} next onClick={() => onOpen({ kind: 'detachments' })} />}
          {PHOTO_EDIT && <label className="list-row act"><span className="row-text"><b>Change the emblem</b></span><input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void setEmblem(f, emblemKey(list.factionId, list.subfaction)).then(setSaid); }} /></label>}
        </div>
        <ArmyRules a={a} names={names} />
        <div className="list">
          <Row tone="act" title="Share the list" sub={said || undefined} onClick={() => void share(list.name || 'Army list', armyText(a)).then(setSaid)} />
          {list.units.length > 0 && <Row tone="bad" armed={sureEmpty} title={sureEmpty ? 'Tap again to reset' : 'Reset army'} sub="Removes every unit and Detachment" onClick={empty} />}
          {onDelete && <Row tone="bad" armed={sureDelete} title={sureDelete ? 'Tap again to delete' : 'Delete army'} onClick={remove} />}
        </div>
      </main>
    </>
  );
}

/** Copies the list, then offers the device's own share sheet. Returns what to tell the player. */
async function share(title: string, text: string): Promise<string> {
  const copied = await navigator.clipboard?.writeText(text).then(() => true, () => false);
  try { if (navigator.share) { await navigator.share({ title, text }); return 'Shared'; } } catch { /* closed without sharing */ }
  return copied ? 'Copied' : 'This browser does not let a page copy or share';
}

async function setEmblem(file: File, key: string): Promise<string> {
  try {
    const im = await createImageBitmap(file), n = 160, c = document.createElement('canvas'), k = Math.max(n / im.width, n / im.height);
    c.width = c.height = n;
    c.getContext('2d')!.drawImage(im, (n - im.width * k) / 2, (n - im.height * k) / 2, im.width * k, im.height * k);
    return setPortrait(key, c.toDataURL('image/png')) ? 'Emblem changed' : 'Could not save the picture';
  } catch { return 'Could not read the picture'; }
}
