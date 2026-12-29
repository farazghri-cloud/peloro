const CACHE_NAME = 'peloro-pwa-v8';
const MEDIA_CACHE_NAME = 'peloro-media-cache-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== MEDIA_CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', () => {
  // Always let browser fetch fresh app resources (media uses dedicated peloro-media-cache-v1)
});

// Real Background Web Push (works when app is completely closed on iOS 16.4+ PWA, Android & Desktop!)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Peloro',
    body: 'پیام جدید',
    chatId: '',
    tag: 'peloro-push',
    requireInteraction: false,
    forceShow: false,
  };

  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const hasFocusedVisibleClient = clients.some(
        (c) => c.visibilityState === 'visible' && c.focused
      );
      if (hasFocusedVisibleClient && !payload.forceShow) {
        return;
      }

      return self.registration.showNotification(payload.title || 'Peloro', {
        body: payload.body || '',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: payload.tag || (payload.chatId ? `peloro-chat-${payload.chatId}` : 'peloro-push'),
        renotify: true,
        requireInteraction: Boolean(payload.requireInteraction),
        vibrate: [180, 70, 180],
        data: { chatId: payload.chatId || '' },
      });
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const chatId = event.notification.data?.chatId || '';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.focus();
          if (chatId) client.postMessage({ type: 'PELORO_OPEN_CHAT', chatId });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(chatId ? `/?chat=${encodeURIComponent(chatId)}` : '/');
      }
    })
  );
});
