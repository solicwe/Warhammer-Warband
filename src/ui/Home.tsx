import { useEffect, useState } from 'react';
import { ArmyRow, armyTitle } from './ArmyRow';
import { useFactions, type FactionIndex } from './data';
import { Group, InputRow, PageHead, Row, Sheet, Toggle } from './kit';
import type { Army } from './library';
import { useOnline, visitStats } from './online';
import { EditRows, SwipeRow, useSwipeRows } from './SwipeRow';
import { leaveAdmin, IS_ADMIN, PHOTO_EDIT, setPhotoEdit, getPublishToken, setPublishToken, publishPortraits, freshPortraitCount, usePortraitsVersion } from './portraits';

const REPO = 'https://github.com/solicwe/Warhammer-Warband';

interface Props {
  armies: Army[];
  index: FactionIndex | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onPlay: () => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
}

/** Photo tools: switch photo editing on or off, and publish the changed photos to the site with the player's own GitHub token. */
function PhotoTools() {
  usePortraitsVersion();
  const [token, setToken] = useState(getPublishToken());
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const publish = async () => {
    setBusy(true);
    try { setMsg(await publishPortraits()); } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not publish'); }
    setBusy(false);
  };
  return (
    <Group title="Photos" side={<span className="row-side">{PHOTO_EDIT ? `${freshPortraitCount()} changed` : 'admin'}</span>}
      note={PHOTO_EDIT && "Publishing uploads the changed photos to the site's GitHub repository with your own token (repo contents write). The token stays on this device."}>
      <Toggle label="Photo editing (the page reloads)" on={PHOTO_EDIT} onFlip={setPhotoEdit} />
      {PHOTO_EDIT && <InputRow label="GitHub token" type="password" placeholder="github_pat_..." autoComplete="off" value={token} onChange={(e) => { setToken(e.target.value); setPublishToken(e.target.value); }} />}
      {PHOTO_EDIT && <Row tone="act" title={busy ? 'Publishing...' : 'Publish photos'} sub={msg} disabled={busy || !freshPortraitCount()} onClick={publish} />}
      <Row tone="act" title="Leave admin" onClick={leaveAdmin} />
    </Group>
  );
}

/** How often people come and how long they stay: under the count of people online. */
function VisitTime({ onClose }: { onClose: () => void }) {
  const [stats, setStats] = useState<[number, number, number][] | null | undefined>();
  useEffect(() => { void visitStats().then(setStats); }, []);
  return (
    <Sheet title="Time per visit" onClose={onClose}>
      {!stats ? <p className="hint">{stats === null ? 'No answer. Try again later.' : 'Loading...'}</p>
        : <div className="list">{stats.map(([visits, minutes, people], i) => <Row key={i} title={['Today', 'Last 7 days', 'Since 28 Dec 2026'][i]} sub={`${people} ${people === 1 ? 'person' : 'people'}, ${visits} ${visits === 1 ? 'visit' : 'visits'}`} side={`${minutes} min`} />)}</div>}
    </Sheet>
  );
}

/** The first page: the player's armies. */
export function Home({ armies, index, onOpen, onNew, onPlay, onDelete, onDuplicate }: Props) {
  const online = useOnline(), [time, setTime] = useState(false);
  const rows = useSwipeRows();
  const facs = useFactions(armies.map((a) => a.factionId));
  return (
    <div className="app">
      <main className="screen">
        <PageHead title={<><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={40} height={40} />Warhammer Warband</>}>{online !== null && <button type="button" className="online" onClick={() => setTime(true)}>{online} online</button>}</PageHead>
        {time && <VisitTime onClose={() => setTime(false)} />}
        {IS_ADMIN && <PhotoTools />}
        <div className="list">
          {!armies.length && <Row tone="act" icon="fight" title="Play a battle" sub="With a ready-made army, against the bot" onClick={onPlay} />}
          <Row tone="act" icon="plus" title="New army" onClick={onNew} />
        </div>
        {armies.length === 0 ? (
          // first visit: what the app is for (also the text a search engine reads once the app runs)
          <p className="hint">
            Play at once with a ready-made army, or build your own for any of the 23 factions. See what its weapons really
            do in the Damage lab, or keep score of a game on a real table in Tabletop.
          </p>
        ) : (
          <Group title={<>Your armies <small>{armies.length}</small></>} side={<EditRows rows={rows} />}>
            {armies.map((a) => (
              <SwipeRow key={a.id} rows={rows} id={a.id} name={armyTitle(a, index)} onCopy={() => onDuplicate(a.id)} onDelete={() => onDelete(a.id)}>
                <ArmyRow a={a} index={index} faction={facs[a.factionId]} bare={rows.open(a.id)} onClick={() => { if (!rows.tapIgnored()) onOpen(a.id); }} />
              </SwipeRow>
            ))}
          </Group>
        )}
        <p className="hint home-foot">
          Like it? <a href={REPO} target="_blank" rel="noopener">Star it on GitHub</a> or <a href={`${REPO}/issues/new?template=feedback.yml`} target="_blank" rel="noopener">send feedback</a>.
        </p>
      </main>
    </div>
  );
}
