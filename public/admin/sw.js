// Notifications de l'admin. Rien n'est mis en cache : l'app est toujours à jour.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* message illisible : notification simple */ }
  const jobs = [
    self.registration.showNotification(data.title || "Laradent", {
      body: data.body || "",
      icon: "/img/icon-192.png",
      badge: "/img/badge.png",
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/admin/" },
    }),
    self.clients.matchAll({ type: "window" }).then((all) => all.forEach((c) => c.postMessage("commande"))),
  ];
  if (typeof data.badge === "number" && "setAppBadge" in self.navigator) {
    jobs.push(data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge());
  }
  event.waitUntil(Promise.all(jobs).catch(() => {}));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/admin/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => new URL(c.url).pathname.startsWith("/admin"));
      if (!open) return self.clients.openWindow(url.href);
      open.postMessage({ open: url.hash });
      return open.focus();
    }),
  );
});
