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
  return current;
}

// The skin: Classic (the look before the redesign, kept on purpose), iPhone or Android (docs/06-frontend-plan.md).
// Stored on the device, set on <html data-skin> before the first paint; Classic sets no attribute.
export type Skin = 'classic' | 'ios' | 'android';
const SKIN_KEY = 'warhammer_skin';

export function getStoredSkin(): Skin {
  try {
    const v = localStorage.getItem(SKIN_KEY);
    if (v === 'classic' || v === 'ios' || v === 'android') return v;
  } catch { /* no storage */ }
  return 'classic';
}

export function applySkin(skin: Skin) {
  try { localStorage.setItem(SKIN_KEY, skin); } catch { /* no storage */ }
  if (typeof document === 'undefined') return;
  if (skin === 'classic') document.documentElement.removeAttribute('data-skin');
  else document.documentElement.setAttribute('data-skin', skin);
}
