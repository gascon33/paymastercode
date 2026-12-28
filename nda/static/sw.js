// Только уведомления. Страницы и данные здесь не сохраняются.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json() } catch { }
  e.waitUntil(Promise.all([self.registration.showNotification(d.title || 'PayMasterCode', { body: d.body || '', tag: d.tag, renotify: !!d.tag, icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/' } }), self.navigator.setAppBadge?.().catch(() => { })]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); let u; try { u = new URL(e.notification.data?.url || '/', self.location.origin); if (u.origin !== self.location.origin) u = new URL('/', self.location.origin) } catch { u = new URL('/', self.location.origin) }
  e.waitUntil((async () => { const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }), w = all.find(x => new URL(x.url).origin === u.origin); if (w) { try { await w.focus(); await w.navigate(u.href); return } catch { } } await self.clients.openWindow(u.href) })());
});
