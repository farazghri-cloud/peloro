import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { initPwaAndServiceWorker } from './lib/notifications';

initPwaAndServiceWorker();

// Only override --app-height when a mobile virtual keyboard is actually open;
// when closed, let 100% cover the full screen edge-to-edge without iOS safe-area double-padding.
function syncViewport() {
  const vv = window.visualViewport;
  const fullHeight = window.innerHeight;
  const visibleHeight = vv ? vv.height : fullHeight;
  const offsetTop = vv ? vv.offsetTop : 0;
  const keyboardOpen = fullHeight - visibleHeight > 120;

  document.documentElement.classList.toggle('keyboard-open', keyboardOpen);
  if (keyboardOpen) {
    document.documentElement.style.setProperty('--app-height', `${Math.round(visibleHeight)}px`);
    document.documentElement.style.setProperty('--app-offset-top', `${Math.round(offsetTop)}px`);
  } else {
    document.documentElement.style.setProperty('--app-height', '100%');
    document.documentElement.style.setProperty('--app-offset-top', '0px');
  }
}

syncViewport();
window.addEventListener('resize', syncViewport);
window.addEventListener('orientationchange', () => setTimeout(syncViewport, 150));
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
