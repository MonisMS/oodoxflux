// Lets the app open without signal. It only keeps the operator's own screens, their photos, a farmer's own page and bills,
// and the app's files.
// Jobs, and work waiting to be sent, are in lib/offline. Everything else still comes from the server.
const SHELL = "dharti-shell-1";
const PAGES = "dharti-pages"; // Filled by lib/offline/store.ts too, and emptied at sign out.
const PHOTOS = "dharti-photos";
const FARMER = "dharti-farmer"; // Filled by lib/offline/pages.ts.
const STATIC = "dharti-static";
const MOST_FILES = 300;
const MOST_PHOTOS = 100;
const WAIT = 3000;
const FARMER_WAIT = 8000; // Longer, because a farmer's copy does not update itself while it is open.

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(["/offline.html", "/icons/icon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith("dharti-shell-") && name !== SHELL) await caches.delete(name);
      // Each new version of the app adds files. The oldest go first.
      const files = await caches.open(STATIC);
      const all = await files.keys();
      for (const old of all.slice(0, Math.max(0, all.length - MOST_FILES))) await files.delete(old);
      await self.clients.claim();
    })(),
  );
});

const find = async (name, key) => (await caches.open(name)).match(key, { ignoreSearch: true, ignoreVary: true });

async function trimCache(cache, limit) {
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - limit))) await cache.delete(old);
}

/** These never change under the same address. */
async function keepFirst(name, request, options = {}) {
  const cache = await caches.open(name);
  const known = await cache.match(request, { ignoreVary: true });
  if (known) return known;
  const response = await fetch(request);
  const isType = !options.imageOnly || (response.headers.get("content-type") ?? "").startsWith("image/");
  if (response.ok && !response.redirected && isType) {
    // A full phone cannot keep it, but it can still show it.
    await cache.put(request, response.clone()).catch(() => {});
    if (options.maxEntries) await trimCache(cache, options.maxEntries).catch(() => {});
  }
  return response;
}

function quickly(request, wait) {
  if (!wait) return fetch(request);
  return Promise.race([fetch(request), new Promise((_, reject) => setTimeout(() => reject(new Error("Too slow")), wait))]);
}

const isOperator = (path) => path === "/op" || path.startsWith("/op/");

async function openPage(request, path) {
  const saved = isOperator(path) ? await find(PAGES, path) : undefined;
  try {
    const response = await quickly(request, saved && WAIT);
    if (saved && response.status >= 500) return saved;
    if (response.ok && !response.redirected && isOperator(path)) await (await caches.open(PAGES)).put(path, response.clone()).catch(() => {});
    return response;
  } catch {
    if (saved) return saved;
    // The app opens on "/", which sends an operator to their jobs.
    if ((path === "/" || path === "/login") && (await find(PAGES, "/op"))) return Response.redirect("/op");
    return (await find(SHELL, "/offline.html")) ?? Response.error();
  }
}

const isFarmer = (path) => path.startsWith("/f/");

async function openFarmerPage(request, path) {
  const saved = await find(FARMER, path);
  try {
    const response = await quickly(request, saved && FARMER_WAIT);
    if (saved && response.status >= 500) return saved;
    if (response.status === 404) {
      // The office stopped this link, so its copies go too.
      const link = path.split("/").slice(0, 3).join("/");
      const pages = await caches.open(FARMER);
      for (const page of await pages.keys()) {
        const kept = new URL(page.url).pathname;
        if (kept === path || (path === link && kept.startsWith(`${link}/`))) await pages.delete(page);
      }
    }
    return response;
  } catch {
    return saved ?? (await find(SHELL, "/offline.html")) ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) event.respondWith(keepFirst(STATIC, request));
  else if (/^\/api\/jobs\/\d+\/photos\/\d+$/.test(url.pathname)) event.respondWith(keepFirst(PHOTOS, request, { imageOnly: true, maxEntries: MOST_PHOTOS }));
  // The picture on the page that says there is no internet.
  else if (url.pathname === "/icons/icon-192.png") event.respondWith(fetch(request).catch(async () => (await find(SHELL, url.pathname)) ?? Response.error()));
  else if (request.mode === "navigate" && isFarmer(url.pathname)) event.respondWith(openFarmerPage(request, url.pathname));
  else if (request.mode === "navigate") event.respondWith(openPage(request, url.pathname));
  // Moving inside the app. When this fails, Next opens the page the normal way, and openPage has it.
  else if (isOperator(url.pathname) && request.headers.has("rsc")) event.respondWith(quickly(request, WAIT).catch(() => Response.error()));
});
