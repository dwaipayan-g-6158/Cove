import { createRoot } from 'react-dom/client';
import { addCollection } from '@iconify/react';
import coveIcons from 'virtual:cove-icons';
import { toast } from 'sonner';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { applyLastAppearance } from '@/lib/last-appearance';
import { prepareOffline } from '@/lib/query-client';

import './index.css';

// The icons the app names are in the bundle, so they draw offline and without a request each.
addCollection(coveIcons);

// Before first paint: the last signed-in theme and dark mode (or the OS preference), so sign-in looks like your Cove.
applyLastAppearance();

// Offline at start: the saved copy of the signed-in user's data goes back first, so the app opens signed in (see lib/offline-cache.ts).
void prepareOffline().then(() => {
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
});

// Offline app shell + installability. Skipped inside the desktop (Tauri) shell, which is not a browser tab.
if ('serviceWorker' in navigator && !('__TAURI_INTERNALS__' in window)) {
  // Register now if `load` already fired (module scripts can run late on fast cached loads).
  const onReady = (fn: () => void) =>
    document.readyState === 'complete' ? fn() : window.addEventListener('load', fn, { once: true });

  let reloading = false;
  const promptUpdate = (worker: ServiceWorker) => {
    toast('New version available', {
      id: 'sw-update',
      duration: Infinity,
      action: {
        label: 'Reload',
        onClick: () => {
          navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (reloading) return;
            reloading = true;
            window.location.reload();
          });
          worker.postMessage({ type: 'SKIP_WAITING' });
        },
      },
    });
  };

  onReady(() => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        // Only prompt when replacing an existing worker; a first install just activates.
        if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const next = reg.installing;
          next?.addEventListener('statechange', () => {
            if (next.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(next);
          });
        });
      })
      .catch((err) => {
        console.warn('Service worker registration failed', err);
      });
  });
}
