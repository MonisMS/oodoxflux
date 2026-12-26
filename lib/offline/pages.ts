/** Keeps pages and every file they load, for the service worker to use. `change` edits a page's HTML first. See public/sw.js. */
export async function savePages(name: string, paths: string[], change = (html: string) => html) {
  if (process.env.NODE_ENV !== "production" || !("caches" in window)) return;
  const pages = await caches.open(name);
  const files = await caches.open("dharti-static");
  const needed = new Set(
    performance.getEntriesByType("resource").map((entry) => new URL(entry.name)).filter((url) => url.origin === location.origin && url.pathname.startsWith("/_next/static/")).map((url) => url.pathname + url.search),
  );
  for (const path of paths) {
    const page = await fetch(path);
    if (!page.ok || page.redirected) throw new TypeError("This page could not be saved");
    const html = await page.text();
    await pages.put(path, new Response(change(html), { headers: { "Content-Type": "text/html; charset=utf-8" } }));
    for (const [file] of html.matchAll(/\/_next\/static\/[\w./~?=%@+-]+/g)) needed.add(file);
  }
  for (const file of needed) if (!(await files.match(file))) await files.add(file).catch(() => {});
}

const FARMER = "dharti-farmer";
const MOST_PAGES = 12;

/**
 * Keeps a farmer's page and newest bills on their phone. Each copy is marked with the time it was made, so the page
 * can say it is a copy and hide what needs the internet: `live-only` and `saved-only` in globals.css.
 */
export async function saveFarmerPages(paths: string[]) {
  await savePages(FARMER, paths, (html) => html.replace("<html", `<html data-saved="${/data-made-at="(\d+)"/.exec(html)?.[1] ?? ""}"`));
  const pages = await caches.open(FARMER);
  const old = (await pages.keys()).filter((page) => !paths.includes(new URL(page.url).pathname));
  for (const page of old.slice(0, Math.max(0, old.length + paths.length - MOST_PAGES))) await pages.delete(page);
}

/** For a shared office phone: at sign out, farmers' pages opened on it are removed. */
export const forgetFarmerPages = async () => {
  if ("caches" in window) await caches.delete(FARMER).catch(() => false);
};
