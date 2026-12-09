import { useRef, useState } from 'react';
import { RULES } from '../engine/config';
import { listPoints } from '../engine/army';
import { Emblem, titleCase } from './ArmyBuilder';
import { useFactions, type FactionIndex } from './data';
import { Icon } from './Icon';
import type { Army } from './library';
import { Toggle } from './SetRows';
import { leaveAdmin, IS_ADMIN, PHOTO_EDIT, setPhotoEdit, getPublishToken, setPublishToken, publishPortraits, freshPortraitCount, usePortraitsVersion } from './portraits';

interface Props {
  armies: Army[];
  index: FactionIndex | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
}

/** Photo tools: switch photo editing on or off, and publish the changed photos to the site with the player's own GitHub token. */
function PhotoTools() {
  usePortraitsVersion();
  const [token, setToken] = useState(getPublishToken());
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="admin-photos" aria-label="Photos">
      <div className="sec-head"><b>Photos</b><span>{PHOTO_EDIT ? `${freshPortraitCount()} changed` : 'admin'}</span></div>
      <div className="list-group setup-rows">
        <Toggle label="Photo editing (the page reloads)" on={PHOTO_EDIT} onFlip={setPhotoEdit} />
        {PHOTO_EDIT && (
          <label className="set-line"><span className="grow">GitHub token</span>
            <input className="set-input" type="password" aria-label="GitHub token" placeholder="github_pat_..." autoComplete="off" value={token} onChange={(e) => { setToken(e.target.value); setPublishToken(e.target.value); }} />
          </label>
        )}
      </div>
      {PHOTO_EDIT && <div className="hint">Publishing uploads the changed photos to the site's GitHub repository with your own token (repo contents write). The token stays on this device.</div>}
      {msg && <div className="hint">{msg}</div>}
      <div className="prompt-acts">
        <button type="button" className="btn prompt-no" onClick={leaveAdmin}>Leave admin</button>
        {PHOTO_EDIT && <button type="button" className="btn primary prompt-yes" disabled={busy || !freshPortraitCount()} onClick={async () => { setBusy(true); try { setMsg(await publishPortraits()); } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not publish'); } setBusy(false); }}>{busy ? 'Publishing...' : 'Publish photos'}</button>}
      </div>
    </section>
  );
}

export function Home({ armies, index, onOpen, onNew, onDelete, onDuplicate }: Props) {
  // Edit shows a delete button on each army; the first tap arms it, the second deletes (owner, 7 Dec 2026)
  const [editing, setEditing] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  // a swipe from right to left on one army opens its Duplicate / Delete, as in iOS Mail; a swipe back or a tap closes it
  // (owner, 9 Dec 2026)
  const [swiped, setSwiped] = useState<string | null>(null);
  const touch = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const onTouchStart = (id: string) => (e: React.TouchEvent) => { const t = e.touches[0]; touch.current = { id, x: t.clientX, y: t.clientY, moved: false }; };
  const onTouchMove = (e: React.TouchEvent) => {
    const t0 = touch.current; if (!t0 || t0.moved) return;
    const t = e.touches[0]; const dx = t.clientX - t0.x, dy = t.clientY - t0.y;
    if (Math.abs(dx) < 30 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    t0.moved = true;
    if (dx < 0) { setSwiped(t0.id); setArmed(null); } else if (swiped === t0.id) setSwiped(null);
  };
  const swipeEnd = useRef(0); // when the last swipe ended: the click the browser sends after it is not a tap
  const onTouchEnd = () => { if (touch.current?.moved) swipeEnd.current = Date.now(); touch.current = null; };
  const facs = useFactions(armies.map((a) => a.factionId)); // points with the duplicate tax, as in the army builder
  const factionName = (id: string) => index?.factions.find((f) => f.id === id)?.name ?? id;

  return (
    <div className="app home">
      <main className="screen">
        <header className="big-head">
          <h1 className="home-brand"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={40} height={40} />Warhammer Warband</h1>
          {/* one way to make an army: the "New army" row below (owner, 7 Dec 2026: "two + buttons, keep one") */}
        </header>
        {IS_ADMIN && <PhotoTools />}
        <section className="group" aria-label="Your armies">
          <div className="group-head">
            <h3>Your armies</h3>
            <span className="group-count num">{armies.length}</span>
            {armies.length > 0 && <button type="button" className="group-edit" onClick={() => { setEditing(!editing); setArmed(null); setSwiped(null); }}>{editing ? 'Done' : 'Edit'}</button>}
          </div>
          <button className="list-new" onClick={onNew}><Icon name="plus" size={20} /><span>New army</span></button>
          {armies.length === 0 && (
            // first visit: what the app is for, in two lines (also the text a search engine reads once the app runs)
            <p className="list-note">
              Build an army list for any of the 23 factions, then play it against the bot in Battles, see what its weapons
              really do in the Damage lab, or keep score of a game on a real table in Tabletop.
            </p>
          )}
          {armies.map((a) => {
            const size = RULES.battleSizes.find((b) => b.id === a.battleSize) ?? RULES.battleSizes[0];
            const pts = listPoints(a, facs[a.factionId]);
            const over = pts > size.points;
            const rawName = a.name?.trim();
            const isGenericName = !rawName || rawName.toLowerCase() === 'new army' || rawName.toLowerCase() === 'untitled army';
            const armyTitle = isGenericName
              ? (a.subfaction ? `${titleCase(a.subfaction)} Force` : `${factionName(a.factionId)} Army`)
              : a.name;
            return (
              <div key={a.id} className={`army ${editing || swiped === a.id ? 'editing' : ''} ${swiped === a.id ? 'swiped' : ''}`} onTouchStart={onTouchStart(a.id)} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
                <button className="army-main" onClick={() => {
                  if (Date.now() - swipeEnd.current < 400) return;
                  if (swiped) { setSwiped(null); setArmed(null); return; }
                  onOpen(a.id);
                }}>
                  <Emblem factionId={a.factionId} sub={a.subfaction} />
                  <span className="army-text">
                    <span className="army-title">{armyTitle}</span>
                    <span className="army-pieces">
                      <i>{factionName(a.factionId)}</i>
                      {a.subfaction && <i>{titleCase(a.subfaction)}</i>}
                      {a.detachments.length ? a.detachments.map((d) => <i key={d} className="det">{d}</i>) : <i className="det none">No Detachment yet</i>}
                    </span>
                  </span>
                  <span className={`army-side ${over ? 'over' : ''}`}><b className="num">{pts}</b><span className="num">/ {size.points} pts</span></span>
                </button>
                {(editing || swiped === a.id) && armed !== a.id && (
                  <button type="button" className="army-del army-dup" aria-label={`Duplicate ${armyTitle}`} onClick={() => onDuplicate(a.id)}><Icon name="duplicate" size={20} /></button>
                )}
                {(editing || swiped === a.id) && (
                  <button type="button" className={`army-del ${armed === a.id ? 'armed' : ''}`} aria-label={armed === a.id ? `Delete ${armyTitle} now` : `Delete ${armyTitle}`}
                    onClick={() => { if (armed === a.id) { onDelete(a.id); setArmed(null); setSwiped(null); } else setArmed(a.id); }}>
                    {armed === a.id ? 'Delete' : <Icon name="delete" size={20} />}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      </main>
    </div>
  );
}
