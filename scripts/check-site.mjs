import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { buildAll, normalizeState, PUBLIC_ORIGIN, SOCIAL_IMAGE, CHACAS_IMAGE } from "../lib/site-builder.js";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFile(resolve(root, file), "utf8");
const state = JSON.parse(await read("data/content.json"));
const home = await read("index.html");
const manifest = process.argv[2] ? JSON.parse(await readFile(process.argv[2], "utf8")) : null;
const files = new Set(Array.isArray(manifest) ? manifest : []);
async function inventory(dir = "") {
  for (const entry of await readdir(resolve(root, dir), { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const path = dir + entry.name;
    if (entry.isDirectory()) await inventory(path + "/");
    if (entry.isFile()) files.add(path);
  }
}
await inventory();
assert.equal(state.site.baseUrl, PUBLIC_ORIGIN);
assert.ok(state.tours.length > 0 && state.tours.length <= 28);
assert.equal(new Set(state.tours.map(({ slug }) => slug)).size, state.tours.length);
assert.ok(state.tours.every((tour) => tour.images.length <= 8 && tour.name && tour.cardDescription && tour.schedule));
const built = buildAll(home, state).files;
const versionedFiles = home.includes("/assets/build/");
const publicAssets = await Promise.all(["styles.css", "script.js"].map(async (file) => {
  const bytes = await readFile(resolve(root, file));
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  return "assets/build/" + file.replace(/\.(css|js)$/, "." + hash + ".$1");
}));
const stableAssetPaths = (html) => html
  .replace(/href="\/assets\/build\/styles\.[a-f0-9]{16}\.css"/g, 'href="/styles.css"')
  .replace(/src="(?:(?:\.\.\/|\/)?script|\/assets\/build\/script\.[a-f0-9]{16})\.js"/g, 'src="/script.js"');
for (const [file, content] of Object.entries(built)) {
  const actual = await read(file);
  assert.equal(file.endsWith(".html") ? stableAssetPaths(actual) : actual,
    file.endsWith(".html") ? stableAssetPaths(content) : content, "Regeneración estable en " + file);
  if (versionedFiles && file.endsWith(".html")) {
    for (const asset of publicAssets) assert.ok(actual.includes("/" + asset), file + " no usa la versión vigente de " + asset);
  }
}
assert.equal(normalizeState({ ...state, site: { baseUrl: "https://rimaturismoperu.pages.dev" } }).site.baseUrl, PUBLIC_ORIGIN);
const slugs = [...new Set([...await read("sitemap.xml").then((txt) => txt.matchAll(/<loc>([^<]+)<\/loc>/g))].map((m) => m[1]))];
const findFile = (pathname) => {
  const path = decodeURI(pathname).replace(/^\/+/, "");
  return [path, path.endsWith("/") ? path + "index.html" : path + ".html", path + "/index.html"].find((p) => files.has(p));
};
const unique = new Set();
for (const href of slugs) {
  const page = new URL(href);
  assert.equal(page.origin, PUBLIC_ORIGIN);
  assert.ok(!page.pathname.includes(".html"), "El sitemap contiene una URL redirigida: " + href);
  const file = findFile(page.pathname || "/") || (page.pathname === "/" ? "index.html" : "");
  assert.ok(file, "El sitemap apunta a una página inexistente: " + href);
  const html = await read(file);
  assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
  assert.ok(html.includes('rel="canonical" href="' + href + '"'));
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  assert.ok(title && !unique.has(title), "Título duplicado en " + file);
  unique.add(title);
  const jsonLD = html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)?.[1];
  assert.ok(JSON.parse(jsonLD)["@context"]);
}
for (const file of ["admin/index.html", ...Object.keys(built).filter((x) => x.endsWith(".html"))]) {
  const html = await read(file);
  const base = PUBLIC_ORIGIN + "/" + (file === "index.html" ? "" : file.replace(/index\.html$/, "").replace(/\.html$/, ""));
  for (const [, raw] of html.matchAll(/\b(?:href|src|poster)="([^"]+)"/g)) {
    if (raw.startsWith("#")) continue;
    const url = new URL(raw.replaceAll("&amp;", "&"), base);
    if (url.origin !== PUBLIC_ORIGIN || url.pathname === "/") continue;
    assert.ok(findFile(url.pathname), file + " → " + url.pathname + " no existe.");
  }
  if (file.startsWith("tours/")) assert.ok(html.includes("/catalogo/"));
}
assert.ok(home.includes(PUBLIC_ORIGIN + "/" + SOCIAL_IMAGE));
assert.ok(home.includes("Rima Turismo Perú</h1>"));
assert.ok(files.has(CHACAS_IMAGE));
assert.ok((await stat(resolve(root, SOCIAL_IMAGE))).size < 300_000, "Imagen social excesivamente pesada");
assert.ok((await read("_headers")).includes("/admin/*\n  Cache-Control: no-store\n  X-Robots-Tag: noindex"));
const robots = await read("robots.txt");
assert.ok(robots.includes("Sitemap: " + PUBLIC_ORIGIN + "/sitemap.xml"));
assert.ok(!robots.includes("Disallow: /admin/"), "Permite que los buscadores vean el noindex");
for (const tour of state.tours) {
  for (const media of [...tour.images.map((image) => image.path), tour.video].filter(Boolean)) assert.ok(files.has(media), tour.slug + " refiere un archivo inexistente: " + media);
}
console.log("SEO, enlaces, datos estructurados y medios: " + slugs.length + " URLs canónicas, " + state.tours.length + " tours.");
