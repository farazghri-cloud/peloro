import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { initPwaAndServiceWorker } from './lib/notifications';

initPwaAndServiceWorker();

// Lock the app frame to the exact visible visualViewport when the mobile keyboard opens
// so the top chat header (avatar, name, status) NEVER scrolls off-screen like on raw iOS Safari.
let maxViewportHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;
let lastOrientation = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
let wasKeyboardOpen = false;

function syncViewport() {
  const vv = window.visualViewport;
  const orientation = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait';
  if (orientation !== lastOrientation) {
    lastOrientation = orientation;
    maxViewportHeight = vv ? vv.height : window.innerHeight;
  }

  const visibleHeight = vv ? vv.height : window.innerHeight;
  const offsetTop = vv ? Math.max(0, vv.offsetTop) : 0;

  if (visibleHeight > maxViewportHeight) {
    maxViewportHeight = visibleHeight;
  }

  const keyboardOpen = maxViewportHeight - visibleHeight > 110;
  document.documentElement.classList.toggle('keyboard-open', keyboardOpen);

  if (keyboardOpen) {
    document.documentElement.style.setProperty('--app-height', `${Math.round(visibleHeight)}px`);
    document.documentElement.style.setProperty('--app-offset-top', `${Math.round(offsetTop)}px`);

    if (!wasKeyboardOpen) {
      // Keep latest messages visible right above the composer when keyboard opens
      requestAnimationFrame(() => {
        const scroller = document.querySelector('.messages-scroll');
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });
    }
  } else {
    document.documentElement.style.setProperty('--app-height', '100%');
    document.documentElement.style.setProperty('--app-offset-top', '0px');
    if (window.scrollY !== 0) {
      window.scrollTo(0, 0);
    }
  }
  wasKeyboardOpen = keyboardOpen;
}

function scheduleViewportSync() {
  syncViewport();
  setTimeout(syncViewport, 60);
  setTimeout(syncViewport, 180);
  setTimeout(syncViewport, 340);
  setTimeout(syncViewport, 520);
}

syncViewport();
window.addEventListener('resize', syncViewport);
window.addEventListener('scroll', syncViewport, { passive: true });
window.addEventListener('orientationchange', () => setTimeout(scheduleViewportSync, 180));
document.addEventListener('focusin', scheduleViewportSync);
document.addEventListener('focusout', scheduleViewportSync);

if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncViewport);
  window.visualViewport.addEventListener('scroll', syncViewport);
}

// Check for SW updates whenever returning to the app on iOS/Android
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && 'serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistration().then((reg) => reg?.update()).catch(() => {});
  }
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
