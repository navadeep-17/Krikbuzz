import { useEffect, useRef, useState } from 'react';

/** Registers the service worker and reports when a newer release is waiting to take over. */
export function useAppShell() {
  const [waiting, setWaiting] = useState(null);
  const accepted = useRef(false);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const reload = () => accepted.current && location.reload();
    const message = ({ data }) => {
      if (data?.type === 'open' && data.hash) location.hash = data.hash;
    };
    navigator.serviceWorker.addEventListener('controllerchange', reload);
    navigator.serviceWorker.addEventListener('message', message);
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        const watch = (worker) =>
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller)
              setWaiting(worker);
          });
        if (registration.waiting && navigator.serviceWorker.controller)
          setWaiting(registration.waiting);
        registration.addEventListener('updatefound', () => watch(registration.installing));
      })
      .catch(() => {});
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', reload);
      navigator.serviceWorker.removeEventListener('message', message);
    };
  }, []);
  const update = () => {
    accepted.current = true;
    waiting?.postMessage('activate-update');
  };
  return { updateReady: !!waiting, update };
}
