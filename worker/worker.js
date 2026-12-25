import { buildAll, normalizeState, PUBLIC_ORIGIN, MAX_MEDIA_BYTES } from "../lib/site-builder.js";
import { writeStats, readStats } from "./stats.js";
import { keepLegacyImage, keepOriginalMedia, storageBytes } from "./media.js";

const encoder = new TextEncoder();
const loginAttempts = new Map();
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE_BODY_BYTES = 1_100_000;
const MAX_TOURS = 28;
const SESSION_SECONDS = 8 * 60 * 60;

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    try {
      verifyConfiguration(env);
      if (origin && !allowedOrigins(env).has(origin)) {
        throw httpError(403, "Origen no autorizado.");
      }
      const url = new URL(request.url);
      if (url.pathname === "/api/health" && request.method === "GET") return json({ ok: true }, 200, cors);
      if (url.pathname === "/api/stats/event" && request.method === "POST") return await writeStats(request, env, cors, { readJson });
      if (url.pathname === "/api/login" && request.method === "POST") return await login(request, env, cors);
      if (url.pathname.startsWith("/api/password/") && origin !== PUBLIC_ORIGIN) throw httpError(403, "Origen no autorizado.");
      if (url.pathname === "/api/password/status" && request.method === "GET") {
        return json({ canChange: Boolean(env.RIMA_STATS), canRecover: canEmailReset(env) }, 200, cors);
      }
      if (url.pathname === "/api/password/recovery" && request.method === "POST") return await sendRecoveryLink(request, env, cors);
      if (url.pathname === "/api/password/reset" && request.method === "POST") return await resetPassword(request, env, cors);
      const session = await requireSession(request, env);
      if (url.pathname === "/api/password/change" && request.method === "POST") return await changePassword(request, env, cors, session);
      if (url.pathname === "/api/content" && request.method === "GET") {
        const catalog = await getRepoFile(env, "data/content.json");
        const state = normalizeState(JSON.parse(catalog.text));
        state.site.baseUrl = publicSiteUrl(env);
        return json({ state, catalogSha: catalog.sha, adminEmail: session.email }, 200, cors);
      }
      if (url.pathname === "/api/image" && request.method === "POST") return await keepLegacyImage(request, env, cors, MAX_IMAGE_BODY_BYTES, mediaServices);
      if (url.pathname === "/api/media" && request.method === "POST") return await keepOriginalMedia(request, env, cors, url, mediaServices);
      if (url.pathname === "/api/storage" && request.method === "GET") {
        const snapshot = await readRepoTree(env);
        return json({ ok: true, usedBytes: storageBytes(snapshot.tree), maximumBytes: MAX_MEDIA_BYTES }, 200, cors);
      }
      if (url.pathname === "/api/stats" && request.method === "GET") return await readStats(url, env, cors, { json });
      if (url.pathname === "/api/publish" && request.method === "POST") return await publish(request, env, cors);
      return json({ error: "Ruta no encontrada." }, 404, cors);
    } catch (error) {
      const status = Number(error.status) || 500;
      const message = status >= 500 ? "El servicio no pudo completar la operación. Revisa la configuración del panel." : error.message;
      if (status >= 500) console.error(error);
      return json({ error: message }, status, cors);
    }
  },
};

const mediaServices = { httpError, readJson, base64ToBytes, readRepoTree, github, commitToRepo, json };

function verifyConfiguration(env) {
  const required = ["ADMIN_EMAIL", "ADMIN_PASSWORD_HASH", "SESSION_SECRET", "GITHUB_TOKEN", "REPO_OWNER", "REPO_NAME", "BRANCH", "ALLOWED_ORIGIN", "PUBLIC_SITE_URL"];
  const missing = required.filter((name) => !env[name]);
  if (missing.length) throw httpError(500, `Configuración incompleta: ${missing.join(", ")}`);
  publicSiteUrl(env);
}

function publicSiteUrl() {
  return PUBLIC_ORIGIN;
}

function allowedOrigins(env) {
  return new Set([PUBLIC_ORIGIN, String(env?.ALLOWED_ORIGIN || "").replace(/\/$/, "")].filter(Boolean));
}

function corsHeaders(origin, env) {
  const allowed = String(env?.ALLOWED_ORIGIN || "").replace(/\/$/, "");
  const normalized = origin.replace(/\/$/, "");
  return {
    "Access-Control-Allow-Origin": normalized && allowedOrigins(env).has(normalized) ? origin : allowed,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
  };
}

function json(value, status, headers = {}) {
  return new Response(JSON.stringify(value), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function readJson(request, maximum = MAX_BODY_BYTES) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > maximum) throw httpError(413, "La carga es demasiado grande.");
  const text = await request.text();
  if (text.length > maximum) throw httpError(413, "La carga es demasiado grande.");
  try { return JSON.parse(text); } catch { throw httpError(400, "Los datos recibidos no son válidos."); }
}

async function login(request, env, cors) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const now = Date.now();
  const attempt = loginAttempts.get(ip) || { count: 0, start: now };
  if (now - attempt.start > 15 * 60 * 1000) { attempt.count = 0; attempt.start = now; }
  if (attempt.count >= 8) throw httpError(429, "Demasiados intentos. Espera 15 minutos antes de volver a intentar.");

  const body = (await readJson(request, 4096)) || {};
  const emailMatches = constantTimeEqual(String(body.email || "").trim().toLowerCase(), String(env.ADMIN_EMAIL).trim().toLowerCase());
  const credential = await readAdminCredential(env);
  const candidate = typeof body.password === "string" && body.password.length <= 1024 ? body.password : "";
  const passwordMatches = await verifyPassword(candidate, credential.passwordHash, env.SESSION_SECRET);
  if (!emailMatches || !passwordMatches) {
    attempt.count += 1;
    loginAttempts.set(ip, attempt);
    throw httpError(401, "Correo o contraseña incorrectos.");
  }
  loginAttempts.delete(ip);
  const token = await issueAdminSession(env, credential.revision);
  return json({ token, expiresIn: SESSION_SECONDS }, 200, cors);
}

async function verifyPassword(password, stored, secret) {
  const parts = String(stored || "").split("$");
  if (parts.length === 3 && parts[0] === "hmac-sha256-salted") {
    return constantTimeEqual(await sign(`password:${parts[1]}:${password}`, secret), parts[2]);
  }
  if (parts.length !== 2 || parts[0] !== "hmac-sha256") return false;
  const expected = parts[1];
  const calculated = await sign(`password:${password}`, secret);
  return constantTimeEqual(calculated, expected);
}

function adminEmail(env) {
  return String(env.ADMIN_EMAIL).trim().toLowerCase();
}

async function readAdminCredential(env) {
  const row = env.RIMA_STATS
    ? await env.RIMA_STATS.prepare("SELECT password_hash, revision FROM rima_admin_access WHERE email = ?").bind(adminEmail(env)).first()
    : null;
  return { passwordHash: row?.password_hash || env.ADMIN_PASSWORD_HASH, revision: Number(row?.revision || 0) };
}

function issueAdminSession(env, revision) {
  return createSession({ email: adminEmail(env), revision, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS }, env.SESSION_SECRET);
}

async function newPasswordHash(password, secret) {
  if (typeof password !== "string" || password.length < 16 || password.length > 256) {
    throw httpError(400, "Usa una contraseña de entre 16 y 256 caracteres.");
  }
  const salt = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16)));
  const digest = await sign(`password:${salt}:${password}`, secret);
  return `hmac-sha256-salted$${salt}$${digest}`;
}

async function changePassword(request, env, cors, session) {
  if (!env.RIMA_STATS) throw httpError(503, "El cambio de contraseña aún no está disponible.");
  const body = (await readJson(request, 4096)) || {};
  const { passwordHash, revision } = await readAdminCredential(env);
  const current = typeof body.currentPassword === "string" && body.currentPassword.length <= 1024 ? body.currentPassword : "";
  if (revision !== Number(session.revision || 0)) throw httpError(409, "Tu acceso cambió. Vuelve a ingresar.");
  if (!current || !await verifyPassword(current, passwordHash, env.SESSION_SECRET)) throw httpError(400, "La contraseña actual es incorrecta.");
  if (current === body.password) throw httpError(400, "Elige una contraseña distinta a la actual.");
  const hash = await newPasswordHash(body.password, env.SESSION_SECRET);
  const saved = await env.RIMA_STATS.prepare(`
    INSERT INTO rima_admin_access (email, password_hash, revision) VALUES (?, ?, 1)
    ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, revision = rima_admin_access.revision + 1,
      recovery_digest = NULL, recovery_expires = 0
    WHERE rima_admin_access.revision = ?
  `).bind(adminEmail(env), hash, revision).run();
  if (saved.meta.changes !== 1) throw httpError(409, "Tu acceso cambió. Vuelve a ingresar.");
  return json({ ok: true, token: await issueAdminSession(env, revision + 1) }, 200, cors);
}

function canEmailReset(env) {
  return Boolean(env.RIMA_STATS && env.RIMA_EMAIL?.send && env.RIMA_MAIL_FROM);
}

async function recoveryDigest(token) {
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token))));
}

async function sendRecoveryLink(request, env, cors) {
  if (!canEmailReset(env)) throw httpError(503, "La recuperación por correo aún no está disponible.");
  const accepted = () => json({ ok: true }, 200, cors);
  const { email } = (await readJson(request, 1024)) || {};
  const account = adminEmail(env);
  if (typeof email !== "string" || email.trim().toLowerCase() !== account) return accepted();
  const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await recoveryDigest(token);
  const now = Math.floor(Date.now() / 1000);
  const issued = await env.RIMA_STATS.prepare(`
    INSERT INTO rima_admin_access (email, recovery_digest, recovery_expires, recovery_next) VALUES (?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET recovery_digest = excluded.recovery_digest,
      recovery_expires = excluded.recovery_expires, recovery_next = excluded.recovery_next
    WHERE rima_admin_access.recovery_next <= ?
  `).bind(account, digest, now + 900, now + 300, now).run();
  if (issued.meta.changes === 1) {
    const link = `${PUBLIC_ORIGIN}/admin/#restablecer=${token}`;
    try {
      await env.RIMA_EMAIL.send({ from: env.RIMA_MAIL_FROM, to: account,
        subject: "Restablece tu contraseña de Rima Turismo Perú",
        text: `Usa este enlace para elegir una contraseña nueva para el panel de Rima Turismo Perú. Es válido por 15 minutos y se puede usar una sola vez.\n\n${link}\n\nSi no solicitaste el cambio, puedes ignorar este mensaje.` });
    } catch {
      await env.RIMA_STATS.prepare("UPDATE rima_admin_access SET recovery_digest = NULL, recovery_expires = 0, recovery_next = 0 WHERE email = ? AND recovery_digest = ?").bind(account, digest).run();
      console.warn("El proveedor de correo rechazó el envío de recuperación.");
    }
  }
  return accepted();
}

async function resetPassword(request, env, cors) {
  if (!env.RIMA_STATS) throw httpError(503, "La recuperación de contraseña aún no está disponible.");
  const { token, password } = (await readJson(request, 4096)) || {};
  const invalid = () => httpError(400, "Este enlace ya no es válido. Solicita otro desde el panel.");
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw invalid();
  const hash = await newPasswordHash(password, env.SESSION_SECRET);
  const saved = await env.RIMA_STATS.prepare(`
    UPDATE rima_admin_access SET password_hash = ?, revision = revision + 1, recovery_digest = NULL, recovery_expires = 0
    WHERE email = ? AND recovery_digest = ? AND recovery_expires > ?
  `).bind(hash, adminEmail(env), await recoveryDigest(token), Math.floor(Date.now() / 1000)).run();
  if (saved.meta.changes !== 1) throw invalid();
  return json({ ok: true }, 200, cors);
}

async function createSession(payload, secret) {
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await sign(encoded, secret);
  return `${encoded}.${signature}`;
}

async function requireSession(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) throw httpError(401, "La sesión no es válida. Vuelve a ingresar.");
  const [encoded, provided] = auth.slice(7).split(".");
  if (!encoded || !provided) throw httpError(401, "La sesión no es válida. Vuelve a ingresar.");
  const expected = await sign(encoded, env.SESSION_SECRET);
  if (!constantTimeEqual(provided, expected)) throw httpError(401, "La sesión no es válida. Vuelve a ingresar.");
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(encoded))); } catch { throw httpError(401, "La sesión no es válida. Vuelve a ingresar."); }
  if (!Number.isFinite(payload?.exp) || payload.exp < Math.floor(Date.now() / 1000) || payload.email !== adminEmail(env)) throw httpError(401, "La sesión venció. Vuelve a ingresar.");
  const credential = await readAdminCredential(env);
  if (Number(payload.revision || 0) !== credential.revision) throw httpError(401, "Tu contraseña cambió. Vuelve a ingresar.");
  return payload;
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}

function constantTimeEqual(a, b) {
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  return constantTimeBytes(left, right);
}

function constantTimeBytes(left, right) {
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const leftByte = left.length ? left[index % left.length] : 0;
    const rightByte = right.length ? right[index % right.length] : 0;
    diff |= leftByte ^ rightByte;
  }
  return diff === 0;
}

function bytesToBase64Url(bytes) {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(value) {
  return base64ToBytes(value.replaceAll("-", "+").replaceAll("_", "/"));
}

function base64ToBytes(value) {
  const padded = value + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function publish(request, env, cors) {
  const body = await readJson(request);
  if (!body.state || !Array.isArray(body.state.tours)) throw httpError(400, "El catálogo recibido no es válido.");
  if (body.state.tours.length > MAX_TOURS) throw httpError(400, `El plan gratuito admite hasta ${MAX_TOURS} experiencias en este panel.`);
  const state = normalizeState(body.state);
  state.site.baseUrl = publicSiteUrl(env);
  if (!/^51\d{9}$/.test(state.site.whatsapp)) throw httpError(400, "El WhatsApp debe tener 11 dígitos y comenzar con 51.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.site.email)) throw httpError(400, "El correo electrónico no es válido.");
  if (body.state.site?.claimsBookUrl) {
    try {
      const book = new URL(body.state.site.claimsBookUrl);
      if (book.protocol !== "https:" || book.username || book.password || book.href.length > 500) throw new Error();
    } catch {
      throw httpError(400, "Usa el enlace público del Libro de Reclamaciones con https://.");
    }
  }
  if (!state.tours.length) throw httpError(400, "Debe existir al menos una experiencia.");

  const snapshot = await readRepoTree(env);
  const [oldCatalog, indexTemplate] = await Promise.all([getRepoFile(env, "data/content.json", snapshot.headSha), getRepoFile(env, "index.html", snapshot.headSha)]);
  if (!indexTemplate.text.includes("RIMA:2026-DOMINIO-PROPIO")) throw httpError(409, "Falta finalizar la publicación de la nueva versión del sitio.");
  if (body.catalogSha && body.catalogSha !== oldCatalog.sha) throw httpError(409, "El catálogo cambió en otra sesión. Recarga el panel antes de publicar para no sobrescribir cambios.");
  const oldState = normalizeState(JSON.parse(oldCatalog.text));
  const { files } = buildAll(indexTemplate.text, state);
  const existing = new Map(snapshot.tree.filter((item) => item.type === "blob").map((item) => [item.path, item.sha]));
  for (const tour of state.tours) {
    if (tour.images.some(({ path }) => !existing.has(path)) || (tour.video && !existing.has(tour.video))) {
      throw httpError(409, "No se encontró una foto o video del catálogo en el repositorio. Recarga el panel y revisa esa experiencia.");
    }
  }
  const homeMedia = (catalog) => Object.values(catalog.site.homeMedia).flatMap(({ path, poster }) => [path, poster].filter(Boolean));
  if (homeMedia(state).some((path) => path.startsWith("assets/uploads/") && !existing.has(path))) {
    throw httpError(409, "No se encontró una foto o un video de la página. Revisa el archivo antes de publicar.");
  }

  const textEntries = await mapLimit(Object.entries(files), 5, async ([path, content]) => {
    const blob = await github(env, "/git/blobs", { method: "POST", body: { content, encoding: "utf-8" } });
    return { path, mode: "100644", type: "blob", sha: blob.sha };
  });
  const entries = [...textEntries];

  const newTours = new Set(state.tours.map((tour) => tour.slug));
  oldState.tours.filter((tour) => !newTours.has(tour.slug)).forEach((tour) => {
    const path = `tours/${tour.slug}.html`;
    if (existing.has(path)) entries.push({ path, mode: "100644", type: "blob", sha: null });
  });
  const media = (catalog) => [
    ...homeMedia(catalog),
    ...catalog.tours.flatMap((tour) => [...tour.images.map((image) => image.path), tour.video].filter(Boolean)),
  ];
  const currentMedia = new Set(media(state));
  const oldManagedMedia = new Set(media(oldState).filter((path) => path.startsWith("assets/uploads/")));
  oldManagedMedia.forEach((path) => { if (!currentMedia.has(path) && existing.has(path)) entries.push({ path, mode: "100644", type: "blob", sha: null }); });
  const commit = await commitToRepo(env, snapshot, entries, "Actualización desde el panel: " + new Date().toISOString());
  return json({ ok: true, state, commit, catalogSha: textEntries.find(({ path }) => path === "data/content.json").sha }, 200, cors);
}

async function readRepoTree(env) {
  const head = await github(env, "/git/ref/heads/" + encodeURIComponent(env.BRANCH));
  const headSha = head.object.sha;
  const commit = await github(env, "/git/commits/" + headSha);
  const tree = await github(env, "/git/trees/" + commit.tree.sha + "?recursive=1");
  if (tree.truncated || !Array.isArray(tree.tree)) throw httpError(503, "No puede verificarse el tamaño total del repositorio.");
  return { headSha, treeSha: commit.tree.sha, tree: tree.tree };
}

async function commitToRepo(env, snapshot, entries, message) {
  const newTree = await github(env, "/git/trees", { method: "POST", body: { base_tree: snapshot.treeSha, tree: entries } });
  const newCommit = await github(env, "/git/commits", { method: "POST", body: { message, tree: newTree.sha, parents: [snapshot.headSha] } });
  await github(env, "/git/refs/heads/" + encodeURIComponent(env.BRANCH), { method: "PATCH", body: { sha: newCommit.sha, force: false } });
  return newCommit.sha;
}

async function mapLimit(items, limit, callback) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await callback(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function getRepoFile(env, path, ref = env.BRANCH) {
  const result = await github(env, "/contents/" + path + "?ref=" + encodeURIComponent(ref));
  if (!result.content) throw httpError(500, `No se pudo leer ${path}.`);
  return { sha: result.sha, text: new TextDecoder().decode(base64ToBytes(String(result.content).replace(/\s/g, ""))) };
}

async function github(env, path, options = {}) {
  const response = await fetch(`https://api.github.com/repos/${env.REPO_OWNER}/${env.REPO_NAME}${path}`, {
    method: options.method || "GET",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Rimaturismo-Panel",
      "Content-Type": "application/json",
    },
    body: options.encodedBody ?? (options.body ? JSON.stringify(options.body) : undefined),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 409 || response.status === 422) throw httpError(409, "GitHub recibió otro cambio al mismo tiempo. Recarga el panel y vuelve a intentarlo.");
    throw httpError(502, `GitHub no pudo guardar los cambios (${response.status}).`);
  }
  return data;
}
