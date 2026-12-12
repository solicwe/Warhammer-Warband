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
  return current;
}

// One look, iPhone: <html data-skin="ios"> is set in index.html. Classic (6 Dec 2026), Android and the accent colour
// choice (9 Dec 2026) were removed by the owner; the old keys are cleared so nothing reads them again.
try { localStorage.removeItem('warhammer_skin'); localStorage.removeItem('warhammer_accent'); } catch { /* no storage */ }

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
