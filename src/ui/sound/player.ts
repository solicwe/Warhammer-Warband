// The sound of the game: recorded clips and the music of a battle, through one Web Audio context.
// A clip is a file of ./clips; `bolt-1.mp3` and `bolt-2.mp3` are takes of one sound, picked at random. To change a sound,
// swap its file; to give it one more take, add one. Where each comes from: CREDITS.md.
import { KEYS, readText, writeText } from '../../services/storage';
import type { SkillStyle } from '../../engine/types';
import type { WeaponFx } from '../../engine/weaponFx';
import { keptFile } from '../offline';

/** Every weapon look and every ability style has a clip of its own name; these are the others. */
export const OTHER = [
  'shake', 'dice', 'die', 'card', 'point', 'spend', 'press', 'pick', 'good', 'bad', 'score', 'turn', 'over',
  'kill', 'rout', 'wreck', 'shock', 'heal', 'drop', 'charge', 'walk', 'drive', 'stomp', 'fly',
] as const;
export type Clip = WeaponFx | SkillStyle | (typeof OTHER)[number];
export type Channel = 'effects' | 'music';

export const TAKES: Record<string, string[]> = {};
for (const [path, url] of Object.entries(import.meta.glob<string>('./clips/*.mp3', { eager: true, query: '?url&no-inline', import: 'default' }))) {
  (TAKES[path.replace(/.*\/|(-\d+)?\.mp3$/g, '')] ??= []).push(url);
}

export const TRACKS = ['shadows-and-dust', 'juggernaut', 'decoherence'];
const REST_MS = 20_000;

const muted = readText(KEYS.sound) === '0'; // the one switch there was before the two volumes
const stored = (c: Channel, start: number) => Number(readText(KEYS[c]) ?? (muted ? 0 : start));
const level: Record<Channel, number> = { effects: stored('effects', 70), music: stored('music', 50) };
const loudness = (c: Channel) => (level[c] / 100) ** 2; // half way sounds like half as loud

let ctx: AudioContext | undefined;
const out: Partial<Record<Channel, GainNode>> = {};

/** Browsers start sound only inside a tap, and iOS stops it after a call or a locked screen: every tap makes sure it runs. */
function wake() {
  if (!ctx) {
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'ambient'; // beside the player's own music, and silent with the phone's switch
    ctx = new AudioContext();
    // many guns at once stay under the ceiling, and the music steps back for them
    const limit = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 0, ratio: 20 });
    limit.connect(new GainNode(ctx, { gain: 0.8 })).connect(ctx.destination);
    for (const c of ['effects', 'music'] as const) (out[c] = new GainNode(ctx, { gain: loudness(c) })).connect(limit);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  music();
}

export const volume = (c: Channel) => level[c];
export function setVolume(c: Channel, v: number) {
  level[c] = v;
  writeText(KEYS[c], String(v));
  if (out[c]) out[c].gain.value = loudness(c);
  music();
}

const loaded = new Map<string, Promise<AudioBuffer | null>>();
const last = new Map<Clip, number>();
let voices = 0;

/** Plays a clip, `after` ms from now. */
export async function play(clip: Clip, { after = 0, gain = 1 }: { after?: number; gain?: number } = {}) {
  if (!ctx || ctx.state !== 'running' || !level.effects) return;
  const at = ctx.currentTime + after / 1000;
  if (Math.abs(at - (last.get(clip) ?? -1)) < 0.05) return; // two at the same moment are only one, louder
  last.set(clip, at);
  const url = TAKES[clip][Math.floor(Math.random() * TAKES[clip].length)];
  if (!loaded.has(url)) {
    loaded.set(url, fetch(url).then((r) => r.arrayBuffer()).then((b) => ctx!.decodeAudioData(b)).catch(() => { loaded.delete(url); return null; }));
  }
  const buffer = await loaded.get(url);
  if (!buffer || voices > 24 || ctx.currentTime > at + 0.3) return; // a sound that comes late is worse than none
  const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: 0.96 + Math.random() * 0.08 });
  source.connect(new GainNode(ctx, { gain })).connect(out.effects!);
  voices++;
  source.onended = () => { voices--; };
  source.start(Math.max(at, ctx.currentTime));
}

let element: HTMLAudioElement | undefined;
let battle = false, track = 0, resting = 0;

/** Puts the track in: as it is stored on the device (offline.ts), or else straight from the site. */
async function load() {
  const file = `music/${TRACKS[track]}.mp3`, own = await keptFile(file).then((r) => r?.blob()).catch(() => undefined);
  URL.revokeObjectURL(element!.src);
  element!.src = own ? URL.createObjectURL(own) : file;
  music();
}

/** Plays or holds the music: on while a battle is on the screen and the volume is up, one track after the other. */
function music() {
  if (!battle || document.hidden || !level.music) { element?.pause(); return; }
  if (!ctx || resting) return;
  if (!element) {
    element = new Audio();
    ctx.createMediaElementSource(element).connect(out.music!);
    const rest = () => {
      resting = window.setTimeout(() => {
        resting = 0;
        track = (track + 1) % TRACKS.length;
        load();
      }, REST_MS);
    };
    element.addEventListener('ended', rest);
    element.addEventListener('error', rest);
    load();
  }
  if (element.src && element.paused) element.play().catch(() => {}); // refused outside a tap: the next tap starts it
}

/** The music of a battle, from now until the function it returns is called. */
export function battleMusic() {
  battle = true;
  music();
  return () => { battle = false; music(); };
}

if (typeof document !== 'undefined') {
  for (const tap of ['touchend', 'click', 'keydown']) document.addEventListener(tap, wake, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {});
    music();
  });
}
