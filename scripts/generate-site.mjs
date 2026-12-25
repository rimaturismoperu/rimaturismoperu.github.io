import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { buildAll } from "../lib/site-builder.js";

const root = resolve(import.meta.dirname, "..");
const state = JSON.parse(await readFile(resolve(root, "data/content.json"), "utf8"));
const indexTemplate = await readFile(resolve(root, "index.html"), "utf8");
const encodedMedia = [
  ["protegeme.webp.base64", "afiche-protegeme-mincetur.webp"],
  ["distintivo-agencia-registrada.webp.base64", "distintivo-agencia-registrada.webp"],
  ["promperu.png.base64", "promperu.png"],
  ["pueblos-con-encanto.jpg.base64", "pueblos-con-encanto.jpg"],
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
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (!(name.endsWith(".webp") ? webp : name.endsWith(".png") ? png : jpeg)) throw new Error(`Formato de imagen inválido en ${source}.`);
  const path = `assets/gallery/${name}`;
  await mkdir(dirname(resolve(root, path)), { recursive: true });
  await writeFile(resolve(root, path), bytes);
  if (source === "protegeme.webp.base64") state.site.protectionPoster = path;
}
const { files } = buildAll(indexTemplate, state);

await mkdir(resolve(root, "assets/build"), { recursive: true });
const assetPaths = Object.fromEntries(await Promise.all(["styles.css", "script.js"].map(async (file) => {
  const contents = await readFile(resolve(root, file));
  const hash = createHash("sha256").update(contents).digest("hex").slice(0, 16);
  const versioned = "assets/build/" + file.replace(/\.(css|js)$/, "." + hash + ".$1");
  await writeFile(resolve(root, versioned), contents);
  return [file, versioned];
})));

await Promise.all(Object.entries(files).map(async ([path, content]) => {
  const target = resolve(root, path);
  await mkdir(dirname(target), { recursive: true });
  if (path.endsWith(".html")) {
    content = content
      .replace(/href="(?:\/styles|\/assets\/build\/styles\.[a-f0-9]{16})\.css"/g, 'href="/' + assetPaths["styles.css"] + '"')
      .replace(/src="(?:(?:\.\.\/|\/)?script|\/assets\/build\/script\.[a-f0-9]{16})\.js"/g, 'src="/' + assetPaths["script.js"] + '"');
  }
  return writeFile(target, content, "utf8");
}));
console.log(`Sitio generado: ${state.tours.length} experiencias y ${Object.keys(files).length} archivos actualizados.`);
