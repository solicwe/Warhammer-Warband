import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './ui/App';
import { keepAll } from './ui/offline';
import { countMe } from './ui/online';
import { initCloudPortraits, loadImageManifest } from './ui/portraits';
import { initTheme } from './ui/theme';
import './ui/styles/index.css';

initTheme();
loadImageManifest();
initCloudPortraits();
countMe();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline: the built site stores itself on the first visit (dist/sw.js, see the 'offline' plugin in vite.config.ts), then all pictures and the music
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
  navigator.serviceWorker.ready.then(keepAll).catch(() => {});
}

// iOS Safari draws :active (the pressed look of a button) only when the page listens for touches
document.addEventListener('touchstart', () => {}, { passive: true });
