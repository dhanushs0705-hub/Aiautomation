// Never cache or serve an old authenticated page or API response on a shared device.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    // Clear legacy application-owned cache, not unrelated origin caches.
    await caches.delete("folio-shell-v1");
    await self.clients.claim();
  })());
});
