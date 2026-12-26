import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { apiRoot, readStorage, writeStorage } from '../config.js';

const KEY = 'krikbuzz-alerts';
const decodeKey = (value) => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (c) =>
    c.charCodeAt(0),
  );
};

/** 'push' reaches a closed app. 'tab' only works while a tab is open. 'none' is unsupported. */
export function alertSupport() {
  if (!('Notification' in window)) return 'none';
  return 'serviceWorker' in navigator && 'PushManager' in window ? 'push' : 'tab';
}

export function useAlerts() {
  // { mode: 'push' | 'tab', scope: 'match' | 'always', matchNo } or null when off
  const [alerts, setAlerts] = useState(() => {
    const saved = readStorage(KEY);
    return saved && 'Notification' in window && Notification.permission === 'granted'
      ? saved
      : null;
  });
  const save = useCallback((value) => {
    setAlerts(value);
    writeStorage(KEY, value);
  }, []);

  // The browser can drop a subscription on its own. Do not claim alerts are on if it has.
  useEffect(() => {
    if (alerts?.mode !== 'push') return;
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => !subscription && save(null))
      .catch(() => {});
  }, [alerts?.mode, save]);

  const enable = async (scope, matchNo) => {
    const support = alertSupport();
    if (support === 'none') throw Error('This browser does not support notifications.');
    if ((await Notification.requestPermission()) !== 'granted')
      throw Error('Notifications are blocked. Allow them for this site in your browser settings.');
    if (support === 'tab') return save({ mode: 'tab', scope, matchNo });
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const { publicKey } = await api('/api/push/key');
      try {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeKey(publicKey),
        });
      } catch {
        // Some browsers expose the API without a push service behind it.
        return save({ mode: 'tab', scope, matchNo });
      }
    }
    await api(`${apiRoot}/push`, { body: { subscription: subscription.toJSON(), scope } });
    save({ mode: 'push', scope, matchNo });
  };
  const disable = async () => {
    save(null);
    if (alertSupport() !== 'push') return;
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    await subscription.unsubscribe();
    await api(`${apiRoot}/push`, {
      method: 'DELETE',
      body: { endpoint: subscription.endpoint },
    }).catch(
      () => {}, // The server also removes it when the push service reports it gone.
    );
  };
  return { alerts, enable, disable, expire: () => save(null) };
}
