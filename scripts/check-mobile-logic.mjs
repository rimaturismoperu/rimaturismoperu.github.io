import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const script = await readFile(new URL("../script.js", import.meta.url), "utf8");

function node(initial = {}) {
  const events = new Map();
  const attrs = new Map();
  const classes = new Set();
  return {
    hidden: false, dataset: {}, classList: { add: (x) => classes.add(x), remove: (x) => classes.delete(x), contains: (x) => classes.has(x), toggle(x, on) { if (on) classes.add(x); else classes.delete(x); } },
    setAttribute: (k, v) => attrs.set(k, v), getAttribute: (k) => attrs.get(k),
    addEventListener: (k, f) => events.set(k, f), removeEventListener: (k) => events.delete(k),
    emit: (k, e) => events.get(k)?.(e),
    contains: () => false, focus() { this.focused = true; }, ...initial,
  };
}
const menu = node();
const nav = node();
const cardA = node({ dataset: { category: "conchucos" } });
const cardB = node({ dataset: { category: "huaylas" } });
const all = node({ dataset: { filter: "all" } });
const conchucos = node({ dataset: { filter: "conchucos" } });
const broken = node({ complete: true, naturalWidth: 0, dataset: { fallbackSrc: "/assets/tours/pomallucay-01.webp" } });
const preserved = node({ complete: true, naturalWidth: 1536, src: "/assets/photo.webp", dataset: { fallbackSrc: "/second.webp" } });
const body = node();
const ids = { ".menu-toggle": menu, ".main-nav": nav };
const selections = { ".filter-button": [all, conchucos], ".tour-card": [cardA, cardB], "img[data-fallback-src]": [broken, preserved] };
const document = node({ body, querySelector: (s) => ids[s] ?? null, querySelectorAll: (s) => selections[s] ?? [] });
const window = node({ innerWidth: 390, matchMedia: () => ({ matches: true }) });
const navigator = {};
const location = { hostname: "localhost", pathname: "/", origin: "http://localhost" };
vm.runInNewContext(script, { document, window, navigator, location, requestAnimationFrame: (f) => f() });
menu.emit("click");
assert.equal(menu.getAttribute("aria-expanded"), "true");
assert.equal(nav.classList.contains("is-open"), true);
document.emit("keydown", { key: "Escape" });
assert.equal(nav.classList.contains("is-open"), false);
assert.equal(menu.focused, true);
menu.emit("click");
document.emit("pointerdown", { target: node() });
assert.equal(nav.classList.contains("is-open"), false);
conchucos.emit("click");
assert.equal(cardA.hidden, false);
assert.equal(cardB.hidden, true);
all.emit("click");
assert.equal(cardB.hidden, false);
assert.equal(broken.src, "/assets/tours/pomallucay-01.webp");
assert.equal(preserved.src, "/assets/photo.webp");
const css = await readFile(new URL("../styles.css", import.meta.url), "utf8");
assert.match(css, /\.main-nav\.is-open\s*\{\s*display:\s*flex/);
assert.match(css, /\.main-nav\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
assert.match(css, /\.main-nav\s*\{[^}]*overflow-y:\s*auto/);

const storage = new Map();
function traffic(search = "", referrer = "", privacy = false) {
  const doc = node({ visibilityState: "visible", referrer, querySelector: () => null, querySelectorAll: () => [] });
  const events = [];
  vm.runInNewContext(script, {
    document: doc, window, URL, URLSearchParams,
    location: new URL("https://rimaturismoperu.com/tours/punta-olimpica-y-chacas" + search),
    navigator: { globalPrivacyControl: privacy, sendBeacon(_url, data) { events.push(JSON.parse(data)); return true; } },
    sessionStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
  });
  doc.emit("click", { isTrusted: true, target: { closest: () => ({ href: "https://wa.me/51970773171" }) } });
  return events;
}
assert.deepEqual(traffic("?utm_source=Facebook&utm_medium=paid_social").map((event) => event.fuente), ["facebook", "facebook"]);
assert.deepEqual(traffic("", "https://rimaturismoperu.com/").map((event) => event.fuente), ["facebook", "facebook"]);
assert.equal(traffic("", "https://l.instagram.com/")[0].fuente, "instagram");
assert.equal(traffic("", "android-app://com.zhiliaoapp.musically")[0].fuente, "tiktok");
assert.equal(traffic("", "https://t.co/")[0].fuente, "otras-redes");
assert.equal(traffic("?utm_medium=organic_social")[0].fuente, "redes");
assert.equal(traffic("", "https://www.google.com.pe/")[0].fuente, "busqueda");
assert.equal(traffic("", "https://notfacebook.com/")[0].fuente, "referido");
assert.equal(traffic()[0].fuente, "directo");
assert.equal(traffic("", "https://rimaturismoperu.com/")[0].fuente, "interno");
assert.equal(traffic("?utm_source=tiktok", "", true).length, 0);
console.log("Menú móvil, filtros, respaldo de imágenes y canales de estadísticas verificados.");
