import { useState } from 'react';
import { RULES } from '../engine/config';
import { listPoints } from '../engine/army';
import type { GameState } from '../engine/types';
import { Emblem, titleCase } from './ArmyBuilder';
import { useFactions, type FactionIndex } from './data';
import { Icon } from './Icon';
import { ResumeCard } from './ResumeCard';
import { armyColor } from './Sheet';
import type { Army } from './library';
import { leaveAdmin, IS_ADMIN, PHOTO_EDIT, setPhotoEdit, getPublishToken, setPublishToken, publishPortraits, freshPortraitCount, usePortraitsVersion } from './portraits';

interface Props {
  armies: Army[];
  index: FactionIndex | null;
  saved: GameState | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onContinue: () => void;
}

/** Photo tools: switch photo editing on or off, and publish the changed photos to the site with the player's own GitHub token. */
function PhotoTools() {
  usePortraitsVersion();
  const [token, setToken] = useState(getPublishToken());
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="group" aria-label="Photos">
      <div className="group-head"><h3>Photos</h3><span className="group-count num">{PHOTO_EDIT ? freshPortraitCount() : 0}</span></div>
      <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 12px' }}>
        <input type="checkbox" style={{ width: 20, height: 20, flex: 'none' }} checked={PHOTO_EDIT} onChange={(e) => setPhotoEdit(e.target.checked)} />
        Photo editing (the page reloads)
      </label>
      <button type="button" className="btn small ghost" style={{ margin: '0 12px 8px' }} onClick={leaveAdmin}>Leave admin mode (hide this panel on this device)</button>
      {PHOTO_EDIT && (
        <>
          <div className="tiny muted" style={{ padding: '0 12px' }}>Photos changed since the last publish: {freshPortraitCount()}. Publishing uploads them to the site's GitHub repository with your own token (repo contents write). The token stays on this device.</div>
          <input type="password" aria-label="GitHub token" placeholder="GitHub token (github_pat_...)" autoComplete="off" style={{ display: 'block', width: 'calc(100% - 24px)', margin: '6px 12px', padding: '8px 10px', font: '400 14px var(--font-ui)', textTransform: 'none', letterSpacing: 0, borderRadius: 6 }} value={token} onChange={(e) => { setToken(e.target.value); setPublishToken(e.target.value); }} />
          <button type="button" className="btn small" style={{ margin: '4px 12px 8px' }} disabled={busy || !freshPortraitCount()} onClick={async () => { setBusy(true); try { setMsg(await publishPortraits()); } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not publish'); } setBusy(false); }}>{busy ? 'Publishing...' : 'Publish photos to the site'}</button>
          {msg && <div className="tiny" style={{ padding: '0 12px 8px' }}>{msg}</div>}
        </>
      )}
    </section>
  );
}

export function Home({ armies, index, saved, onOpen, onNew, onContinue }: Props) {
  const facs = useFactions(armies.map((a) => a.factionId)); // points with the duplicate tax, as in the army builder
  const factionName = (id: string) => index?.factions.find((f) => f.id === id)?.name ?? id;
  const live = saved && saved.phase !== 'gameover' ? saved : null;

  return (
    <div className="app home">
      <main className="screen">
        <header className="big-head">
          <h1>Armies</h1>
          <button type="button" className="round-btn" aria-label="New army" onClick={onNew}><Icon name="plus" size={22} /></button>
        </header>
        {live && <ResumeCard live={live} onContinue={onContinue} />}
        {IS_ADMIN && <PhotoTools />}
        <section className="group" aria-label="Your armies">
          <div className="group-head">
            <h3>Your armies</h3>
            <span className="group-count num">{armies.length}</span>
          </div>
          <button className="list-new" onClick={onNew}><Icon name="plus" size={20} /><span>New army</span></button>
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
              <div key={a.id} className="army" style={{ ['--accent' as string]: armyColor(a.factionId, a.subfaction), ['--accent-2' as string]: armyColor(a.factionId, a.subfaction) }}>
                <button className="army-main" onClick={() => onOpen(a.id)}>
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
              </div>
            );
          })}
        </section>
      </main>
    </div>
  );
}
