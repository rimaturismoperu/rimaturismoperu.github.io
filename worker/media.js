import { MAX_MEDIA_BYTES, MEDIA_LIMITS, slugify } from "../lib/site-builder.js";

const mediaKinds = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png", "png"],
  "image/webp": ["webp", "webp"],
  "video/mp4": ["mp4", "mp4"],
};
const pagesFileLimit = 20_000;
const generatedAssets = 8; // Imágenes incorporadas y versiones del CSS y JavaScript.

function mediaMatches(bytes, kind) {
  const ascii = (i, s) => Array.from(s).every((c, j) => bytes[i + j] === c.charCodeAt(0));
  if (kind === "jpeg") return bytes.length > 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (kind === "png") return bytes.length > 12 && bytes[0] === 137 && ascii(1, "PNG") && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10;
  if (kind === "webp") return bytes.length > 16 && ascii(0, "RIFF") && ascii(8, "WEBP");
  return bytes.length > 12 && ascii(4, "ftyp");
}

async function readOriginalMedia(request, limit, httpError) {
  const size = Number(request.headers.get("Content-Length") || 0);
  const tooLarge = () => httpError(413, `El archivo supera el límite de ${limit / 1024 ** 2} MiB. El original no se cargó.`);
  if (size > limit) throw tooLarge();
  if (!request.body) throw httpError(400, "No se recibió ningún archivo.");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (!total) throw httpError(400, "El archivo está vacío.");
  if (chunks.length === 1) return chunks[0];
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function originalBase64(bytes) {
  if (typeof bytes.toBase64 === "function") return bytes.toBase64();
  const encoded = [];
  for (let i = 0; i < bytes.length; i += 24_576) encoded.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24_576))));
  return encoded.join("");
}

export async function keepOriginalMedia(request, env, cors, url, services) {
  const { httpError } = services;
  const mime = request.headers.get("Content-Type")?.split(";")[0].toLowerCase();
  if (!Object.hasOwn(mediaKinds, mime)) throw httpError(415, "Usa una foto JPG, PNG o WebP, o un video MP4.");
  const [extension, kind] = mediaKinds[mime];
  const tour = slugify(url.searchParams.get("tour")) || "experiencia";
  const rawName = url.searchParams.get("name") || "";
  const name = slugify(rawName.replace(/\.[^.]+$/, "")).slice(0, 42) || "archivo";
  const bytes = await readOriginalMedia(request, MEDIA_LIMITS[kind], httpError);
  if (!mediaMatches(bytes, kind)) throw httpError(415, "El formato real del archivo no coincide con el formato seleccionado.");
  const draftId = url.searchParams.get("id");
  const reusable = /^[a-f0-9]{16}$/.test(draftId || "");
  const shortId = reusable ? draftId : crypto.randomUUID().slice(0, 8);
  const path = "assets/uploads/" + tour + "-" + name + "-" + shortId + "." + extension;
  return saveMedia(env, cors, bytes, path, name, services, reusable);
}

export async function keepLegacyImage(request, env, cors, limit, services) {
  const { httpError, readJson, base64ToBytes } = services;
  const data = await readJson(request, limit);
  const path = String(data.path || "");
  const value = String(data.base64 || "");
  if (!/^assets\/uploads\/[a-zA-Z0-9_-]{1,180}\.webp$/.test(path) || !value || value.length > 850_000) throw httpError(400, "La foto o su dirección no es válida.");
  let bytes;
  try { bytes = typeof Uint8Array.fromBase64 === "function" ? Uint8Array.fromBase64(value) : base64ToBytes(value); }
  catch { throw httpError(400, "Formato de foto no válido."); }
  if (!mediaMatches(bytes, "webp")) throw httpError(415, "El archivo no es una foto WebP.");
  return saveMedia(env, cors, bytes, path, "foto", services);
}

async function saveMedia(env, cors, bytes, path, name, { httpError, readRepoTree, github, commitToRepo, json }, reusable = false) {
  const snapshot = await readRepoTree(env);
  const used = storageBytes(snapshot.tree);
  const existing = snapshot.tree.find((item) => item.path === path);
  if (existing) {
    const sameSize = Number(existing.size) === bytes.length;
    if (reusable && sameSize) {
      const header = new TextEncoder().encode("blob " + bytes.length + "\0");
      const blob = new Uint8Array(header.length + bytes.length);
      blob.set(header);
      blob.set(bytes, header.length);
      const sha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", blob)), (byte) => byte.toString(16).padStart(2, "0")).join("");
      if (sha === existing.sha) return json({ ok: true, path, size: bytes.length, usedBytes: used, maximumBytes: MAX_MEDIA_BYTES }, 200, cors);
    }
    throw httpError(409, "Ya existe otro archivo con esa dirección.");
  }
  if (snapshot.tree.filter((item) => item.type === "blob").length + generatedAssets >= pagesFileLimit) {
    throw httpError(413, "Se alcanzó el límite de archivos de Cloudflare Pages. Retira contenido antes de hacer otra carga.");
  }
  if (used + bytes.length > MAX_MEDIA_BYTES) throw httpError(413, "La carga superaría el máximo de 1 GB de archivos activos. Retira contenido antes de cargar otra vez.");
  const blob = await github(env, "/git/blobs", { method: "POST", encodedBody: '{"encoding":"base64","content":"' + originalBase64(bytes) + '"}' });
  const entries = [{ path, mode: "100644", type: "blob", sha: blob.sha }];
  await commitToRepo(env, snapshot, entries, "[CF-Pages-Skip] Archivo original cargado desde el panel: " + name);
  return json({ ok: true, path, size: bytes.length, usedBytes: used + bytes.length, maximumBytes: MAX_MEDIA_BYTES }, 200, cors);
}

export function storageBytes(items) {
  return items.filter((item) => item.type === "blob" && item.path.startsWith("assets/")).reduce((sum, item) => sum + Number(item.size || 0), 0);
}
