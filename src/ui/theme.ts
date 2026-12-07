// Theme management: supports 'auto' (system preference), 'light', and 'dark'.
// Persisted in localStorage and synchronized with <html data-theme="...">.

export type ThemeMode = 'auto' | 'light' | 'dark';

const THEME_STORAGE_KEY = 'warhammer_theme_preference';
let inMemoryTheme: ThemeMode = 'auto';

export function getStoredTheme(): ThemeMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const val = localStorage.getItem(THEME_STORAGE_KEY);
      if (val === 'light' || val === 'dark' || val === 'auto') return val;
    }
  } catch {
    // fallback
  }
  return inMemoryTheme;
}

export function applyTheme(theme: ThemeMode) {
  inMemoryTheme = theme;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    }
  } catch {
    // ignore
  }

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (theme === 'auto') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', theme);
    }
  }
}

export function getEffectiveTheme(theme: ThemeMode): 'light' | 'dark' {
  if (theme === 'light') return 'light';
  if (theme === 'dark') return 'dark';
  if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function initTheme(): ThemeMode {
  const current = getStoredTheme();
  applyTheme(current);
  applySkin(getStoredSkin());
  applyEmblem(getStoredEmblem());
  applyAccent(getStoredAccent());
  return current;
}

// The skin: iPhone or Android (docs/06-frontend-plan.md). Classic, the look before the redesign, was retired
// (owner, 6 Dec 2026). Stored on the device, set on <html data-skin> before the first paint.
export type Skin = 'ios' | 'android';
const SKIN_KEY = 'warhammer_skin';

export function getStoredSkin(): Skin {
  try {
    const v = localStorage.getItem(SKIN_KEY);
    if (v === 'ios' || v === 'android') return v;
  } catch { /* no storage */ }
  // nothing chosen yet (or Classic, retired): the skin of the device
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent) ? 'android' : 'ios';
}

export function applySkin(skin: Skin) {
  try { localStorage.setItem(SKIN_KEY, skin); } catch { /* no storage */ }
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-skin', skin);
}

// Army emblem style (owner: "let me choose it in Settings"): E1 a circle in the army colour with the emblem white
// (default), E3 the white circle with the black emblem as before. On <html data-emblem>.
export type EmblemStyle = 'colour' | 'white';
const EMBLEM_KEY = 'warhammer_emblem';

export function getStoredEmblem(): EmblemStyle {
  try { return localStorage.getItem(EMBLEM_KEY) === 'white' ? 'white' : 'colour'; } catch { return 'colour'; }
}

export function applyEmblem(style: EmblemStyle) {
  try { localStorage.setItem(EMBLEM_KEY, style); } catch { /* no storage */ }
  if (typeof document !== 'undefined') document.documentElement.setAttribute('data-emblem', style);
}

// Accent colour for the new skins (Settings). Blue is each skin's own and sets no attribute. On <html data-accent>.
export type Accent = 'blue' | 'green' | 'orange' | 'purple' | 'red' | 'army';
const ACCENT_KEY = 'warhammer_accent';
// 'army': each army page takes its army's standard colour; the other pages stay blue (owner, 7 Dec 2026)
const ACCENTS: Accent[] = ['blue', 'green', 'orange', 'purple', 'red', 'army'];

export function getStoredAccent(): Accent {
  try { const v = localStorage.getItem(ACCENT_KEY) as Accent; return ACCENTS.includes(v) ? v : 'blue'; } catch { return 'blue'; }
}

export function applyAccent(a: Accent) {
  try { localStorage.setItem(ACCENT_KEY, a); } catch { /* no storage */ }
  if (typeof document === 'undefined') return;
  if (a === 'blue') document.documentElement.removeAttribute('data-accent');
  else document.documentElement.setAttribute('data-accent', a);
}

// The battlefield mat (Settings > Map): Ash wastes is the default (owner, 5 Dec 2026); Plain is the flat board.
export type MapMat = 'ash' | 'mars' | 'city' | 'plain';
const MAT_KEY = 'warhammer_map';
const MATS: MapMat[] = ['ash', 'mars', 'city', 'plain'];

export function getStoredMat(): MapMat {
  try { const v = localStorage.getItem(MAT_KEY) as MapMat; return MATS.includes(v) ? v : 'ash'; } catch { return 'ash'; }
}

export function setStoredMat(m: MapMat) {
  try { localStorage.setItem(MAT_KEY, m); } catch { /* no storage */ }
}

// What the board draws over the mat (Settings > Map): deployment zones and objective areas, both on unless switched off
const ZONES_KEY = 'warhammer_zones';
const OBJ_KEY = 'warhammer_obj_areas';
const flagOn = (k: string) => { try { return localStorage.getItem(k) !== 'off'; } catch { return true; } };
const setFlag = (k: string, on: boolean) => { try { localStorage.setItem(k, on ? 'on' : 'off'); } catch { /* no storage */ } };
export const getShowZones = () => flagOn(ZONES_KEY);
export const setShowZones = (on: boolean) => setFlag(ZONES_KEY, on);
export const getShowObjAreas = () => flagOn(OBJ_KEY);
export const setShowObjAreas = (on: boolean) => setFlag(OBJ_KEY, on);
