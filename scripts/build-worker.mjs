import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const builder = (await readFile(resolve(root, "lib/site-builder.js"), "utf8"))
  .replace(/^export\s+/gm, "");
const worker = (await readFile(resolve(root, "worker/worker.js"), "utf8"))
  .replace(/^import\s+\{[^\n]+\}\s+from\s+"\.\.\/lib\/site-builder\.js";\s*\n/, "");
const stats = (await readFile(resolve(root, "worker/stats.js"), "utf8")).replace(/^import[^\n]*\n/, "").replace(/^export\s+/gm, "");
const media = (await readFile(resolve(root, "worker/media.js"), "utf8"))
  .replace(/^import[^\n]*\n/, "").replace(/^export\s+/gm, "");
const banner = `/* Rimaturismo Perú · Worker autónomo generado automáticamente.\n   No coloques contraseñas ni tokens dentro de este archivo. */\n\n`;

await writeFile(resolve(root, "worker/worker-standalone.js"), `${banner}${builder}\n\n${stats}\n\n${media}\n\n${worker.replace(/^import[^\n]*\n/gm, "")}`, "utf8");
console.log("Worker autónomo creado: worker/worker-standalone.js");
