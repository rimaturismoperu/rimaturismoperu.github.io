import worker from "../worker/worker.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { PUBLIC_ORIGIN, MAX_MEDIA_BYTES, MEDIA_LIMITS, CLAIMS_BOOK_URL, buildAll } from "../lib/site-builder.js";

const encoder = new TextEncoder();
const password = "Prueba-Segura-2026";
const secret = "secreto-de-prueba-con-suficiente-longitud";
const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
const bits = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`password:${password}`)));
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");
const env = {
  ADMIN_EMAIL: "panel@rimaturismo.pe",
  ADMIN_PASSWORD_HASH: `hmac-sha256$${b64url(bits)}`,
  SESSION_SECRET: secret,
  GITHUB_TOKEN: "token-de-prueba",
  REPO_OWNER: "rimaturismoperu",
  REPO_NAME: "rimaturismoperu.github.io",
  BRANCH: "main",
  ALLOWED_ORIGIN: "https://rimaturismoperu.pages.dev",
  PUBLIC_SITE_URL: PUBLIC_ORIGIN,
};

const allowedOrigin = { Origin: env.ALLOWED_ORIGIN, "Content-Type": "application/json" };
const health = await worker.fetch(new Request("https://panel.example/api/health", { headers: allowedOrigin }), env);
if (health.status !== 200 || !(await health.json()).ok) throw new Error("Falló la comprobación de salud del Worker.");

const forbidden = await worker.fetch(new Request("https://panel.example/api/health", { headers: { Origin: "https://sitio-ajeno.example" } }), env);
if (forbidden.status !== 403) throw new Error("El Worker no bloqueó un origen ajeno.");

const wrong = await worker.fetch(new Request("https://panel.example/api/login", { method: "POST", headers: allowedOrigin, body: JSON.stringify({ email: env.ADMIN_EMAIL, password: "incorrecta" }) }), env);
if (wrong.status !== 401) throw new Error("El Worker aceptó una contraseña incorrecta.");

const correct = await worker.fetch(new Request("https://panel.example/api/login", { method: "POST", headers: allowedOrigin, body: JSON.stringify({ email: env.ADMIN_EMAIL, password }) }), env);
const session = await correct.json();
if (correct.status !== 200 || !session.token) throw new Error("El Worker no creó una sesión válida.");

const originalFetch = globalThis.fetch;
const realPNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4, 5, 6]);
const realMP4 = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109, 1, 2, 3, 4]);
const db = new DatabaseSync(":memory:");
db.exec(await readFile(new URL("../worker/stats-schema.sql", import.meta.url), "utf8"));
db.exec(await readFile(new URL("../worker/admin-access-schema.sql", import.meta.url), "utf8"));
env.RIMA_STATS = {
  prepare(sql) {
    return { bind(...values) {
      const numbered = Object.fromEntries(values.map((value, i) => [i + 1, value]));
      const args = /\?\d/.test(sql) ? [numbered] : values;
      const stmt = db.prepare(sql);
      return {
        first: async () => stmt.get(...args),
        run: async () => ({ meta: stmt.run(...args) }),
        all: () => ({ results: stmt.all(...args) }),
      };
    } };
  },
  async batch(queries) { return queries.map((query) => query.all()); },
};
const catalog = { site: { email: "panel@rimaturismo.pe" }, tours: [{ slug: "punta-olimpica-y-chacas", name: "Chacas", description: "Recorrido", cardDescription: "Chacas", category: "conchucos", images: [] }] };
const template = await readFile(new URL("../index.html", import.meta.url), "utf8");
let usage = 1234;
const writes = [];
const entries = [];
globalThis.fetch = async (url, options = {}) => {
  const address = String(url);
  const response = (value) => Response.json(value);
  const body = options.body ? JSON.parse(options.body) : {};
  if (address.includes("/contents/data/content.json")) {
    const content = Buffer.from(JSON.stringify(catalog)).toString("base64");
    return response({ content, sha: "catalog-start" });
  }
  if (address.includes("/contents/index.html")) return response({ content: Buffer.from(template).toString("base64"), sha: "template" });
  if (address.endsWith("/git/ref/heads/main")) return response({ object: { sha: "head" } });
  if (address.endsWith("/git/commits/head")) return response({ tree: { sha: "tree" } });
  if (address.endsWith("/git/trees/tree?recursive=1")) return response({ tree: [{ type: "blob", path: "assets/existing.jpg", sha: "existing", size: usage }, { type: "blob", path: "assets/tours/pomallucay-01.webp", sha: "fixed-image", size: 0 }] });
  if (address.endsWith("/git/blobs")) { writes.push(body); return response({ sha: "blob-" + writes.length }); }
  if (address.endsWith("/git/trees")) { entries.push(...body.tree); return response({ sha: "new-tree" }); }
  if (address.endsWith("/git/commits")) {
    assert.deepEqual(body.parents, ["head"]);
    return response({ sha: "committed" });
  }
  if (address.endsWith("/git/refs/heads/main")) { assert.equal(body.force, false); return response({ ok: true }); }
  return new Response(JSON.stringify({ message: "Ruta simulada no encontrada" }), { status: 404, headers: { "Content-Type": "application/json" } });
};

try {
  const authenticatedHeaders = { ...allowedOrigin, Authorization: `Bearer ${session.token}` };
  const contentResponse = await worker.fetch(new Request("https://panel.example/api/content", { headers: authenticatedHeaders }), env);
  const content = await contentResponse.json();
  if (contentResponse.status !== 200 || content.state.site.baseUrl !== env.PUBLIC_SITE_URL) throw new Error("El panel no aplicó la dirección pública al SEO.");

  const request = (path, data = {}, extra = {}) => worker.fetch(new Request("https://panel.example" + path, { ...data, headers: { ...authenticatedHeaders, Origin: PUBLIC_ORIGIN, ...extra } }), env);
  assert.equal(content.catalogSha, "catalog-start");
  const unauthenticated = await worker.fetch(new Request("https://panel.example/api/stats"), env);
  assert.equal(unauthenticated.status, 401);
  for (const [mime, bytes, extension] of [["image/png", realPNG, ".png"], ["video/mp4", realMP4, ".mp4"]]) {
    const response = await request("/api/media?tour=chacas&name=original", { method: "POST", body: bytes }, { "Content-Type": mime });
    assert.equal(response.status, 200, await response.clone().text());
    assert.ok((await response.json()).path.endsWith(extension));
    assert.deepEqual(new Uint8Array(Buffer.from(writes.at(-1).content, "base64")), bytes);
  }
  assert.equal((await request("/api/media", { method: "POST", body: realPNG }, { "Content-Type": "video/mp4" })).status, 415);
  assert.equal((await request("/api/media", { method: "POST", body: new Uint8Array(4 * 1024 * 1024 + 1) }, { "Content-Type": "image/png" })).status, 413);
  assert.equal((await request("/api/media", { method: "POST", body: realMP4 }, { "Content-Type": "video/mp4", "Content-Length": String(MEDIA_LIMITS.mp4 + 1) })).status, 413);
  usage = MAX_MEDIA_BYTES - 1;
  assert.equal((await request("/api/media", { method: "POST", body: realPNG }, { "Content-Type": "image/png" })).status, 413);
  const publish = (catalogSha) => request("/api/publish", { method: "POST", body: JSON.stringify({ state: content.state, catalogSha }) });
  assert.equal((await publish("catalog-sha-obsoleto")).status, 409);
  assert.equal((await publish("catalog-start")).status, 200);
  assert.ok(entries.some((entry) => entry.path === "catalogo/tours-en-chacas.html"), "Publicar conserva los catálogos SEO.");
  assert.ok(entries.some((entry) => entry.path === "turismo-responsable.html"), "Publicar conserva el afiche y la página.");
  const event = (tipo, route = "/tours/punta-olimpica-y-chacas", source = "busqueda", headers = {}) => {
    const req = new Request("https://panel.example/api/stats/event", { method: "POST", headers: { Origin: PUBLIC_ORIGIN, "Content-Type": "text/plain", ...headers }, body: JSON.stringify({ tipo, ruta: route, fuente: source }) });
    Object.defineProperty(req, "cf", { value: { country: "PE", regionCode: "ANC" } });
    return worker.fetch(req, env);
  };
  assert.equal((await event("vista")).status, 204);
  assert.equal((await event("whatsapp")).status, 204);
  for (const channel of ["facebook", "instagram", "tiktok", "otras-redes", "redes"]) await event("vista", "/", channel);
  await event("whatsapp", "/", "instagram");
  await event("vista", "/admin");
  await event("vista", "/", "facebook", { "Sec-GPC": "1" });
  await event("vista", "/", "facebook", { "User-Agent": "facebookexternalhit/1.1" });
  await event("vista", "/", "instagram.com");
  const report = await (await request("/api/stats?periodo=hoy")).json();
  assert.deepEqual(report.totals, { views: 6, clicks: 2 });
  assert.deepEqual(report.regions, [{ label: "Áncash", views: 6, clicks: 2 }]);
  const byChannel = Object.fromEntries(report.channels.map(({ label, views, clicks }) => [label, [views, clicks]]));
  assert.deepEqual(byChannel, {
    Buscadores: [1, 1], Facebook: [1, 0], Instagram: [1, 1], TikTok: [1, 0],
    "Otras redes sociales": [1, 0], "Redes sociales sin identificar": [1, 0],
  });
  const dayBefore = (days) => new Date(Date.parse(report.end + "T00:00:00Z") - days * 86_400_000).toISOString().slice(0, 10);
  db.prepare("INSERT INTO stats_daily(day,path,country,region,channel,views,clicks) VALUES (?, '/', 'PE', 'ANC', 'directo', ?, ?)")
    .run(dayBefore(40), 4, 1);
  db.prepare("INSERT INTO stats_daily(day,path,country,region,channel,views,clicks) VALUES (?, '/', 'PE', 'ANC', 'directo', ?, ?)")
    .run(dayBefore(39), 9, 0);
  const range = await (await request("/api/stats?periodo=personalizado&desde=" + dayBefore(40) + "&hasta=" + dayBefore(39))).json();
  assert.deepEqual(range.totals, { views: 13, clicks: 1 });
  assert.equal(range.days.length, 2);
  assert.equal((await request("/api/stats?periodo=personalizado&desde=" + dayBefore(39) + "&hasta=" + dayBefore(40))).status, 400);
  assert.equal((await request("/api/stats?periodo=personalizado&desde=2025-02-30&hasta=" + report.end)).status, 400);

  const draft = structuredClone(content.state);
  Object.assign(draft.site, { whatsapp: "51987654321", claimsBookUrl: CLAIMS_BOOK_URL });
  draft.site.homeMedia.portada = { path: "assets/gallery/portada-chacas.webp", alt: "Portada de prueba", frame: { fit: "cover", x: 100, y: 0, zoom: 2 } };
  draft.site.homeMedia.chacas.caption = "Video de prueba en Chacas";
  const { files: preview } = buildAll(template, draft);
  for (const html of Object.entries(preview).filter(([path]) => path.endsWith(".html")).map(([, html]) => html)) {
    assert.ok([...html.matchAll(/href="https:\/\/wa\.me\/(\d+)/g)].every((match) => match[1] === "51987654321"));
    assert.ok(html.includes(CLAIMS_BOOK_URL));
  }
  assert.match(preview["index.html"], /data-home-photo="portada"[^>]*alt="Portada de prueba"[^>]*object-view-box:inset/);
  assert.match(preview["index.html"], /data-home-caption="chacas">Video de prueba en Chacas<\/p>/);
} finally {
  globalThis.fetch = originalFetch;
  db.close();
}

console.log("Worker: sesión, CORS, edición concurrente, publicación, originales en bytes, tope 1 GB y estadísticas verificadas localmente.");
