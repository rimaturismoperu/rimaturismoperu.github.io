import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { buildAll } from "../lib/site-builder.js";

const root = resolve(import.meta.dirname, "..");
const state = JSON.parse(await readFile(resolve(root, "data/content.json"), "utf8"));
const indexTemplate = await readFile(resolve(root, "index.html"), "utf8");
const encodedMedia = [
  ["protegeme.webp.base64", "afiche-protegeme-mincetur.webp"],
  ["chacas-iglesia-estatua.webp.base64", "chacas-iglesia-estatua.webp"],
  ["chacas-punta-olimpica-compartir.jpg.base64", "chacas-punta-olimpica-compartir.jpg"],
];
for (const [source, name] of encodedMedia) {
  const encoded = await readFile(resolve(root, "lib", source), "utf8").catch((error) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  if (!encoded) continue;
  const bytes = Buffer.from(encoded, "base64");
  const webp = bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!(name.endsWith(".webp") ? webp : jpeg)) throw new Error(`Formato de imagen inválido en ${source}.`);
  const path = `assets/gallery/${name}`;
  await mkdir(dirname(resolve(root, path)), { recursive: true });
  await writeFile(resolve(root, path), bytes);
  if (source === "protegeme.webp.base64") state.site.protectionPoster = path;
}
const { files } = buildAll(indexTemplate, state);

await Promise.all(Object.entries(files).map(async ([path, content]) => {
  const target = resolve(root, path);
  await mkdir(dirname(target), { recursive: true });
  return writeFile(target, content, "utf8");
}));
console.log(`Sitio generado: ${state.tours.length} experiencias y ${Object.keys(files).length} archivos actualizados.`);
