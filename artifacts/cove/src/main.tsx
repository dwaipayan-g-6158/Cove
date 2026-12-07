import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);

// Offline app shell + installability. Skipped inside the desktop (Tauri) shell, which is not a browser tab.
if ('serviceWorker' in navigator && !('__TAURI_INTERNALS__' in window)) {
  // Register now if `load` already fired (module scripts can run late on fast cached loads).
  const onReady = (fn: () => void) =>
    document.readyState === 'complete' ? fn() : window.addEventListener('load', fn, { once: true });
  onReady(() => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
      console.warn('Service worker registration failed', err);
    });
  });
}
