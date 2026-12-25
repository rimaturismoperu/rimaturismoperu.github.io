import { PUBLIC_ORIGIN } from "../lib/site-builder.js";

const rtStatsPeriods = Object.freeze({ hoy: 1, semana: 7, mes: 30, trimestre: 90, anio: 365 });
const rtChannels = Object.freeze({
  directo: "Directo o sin referencia",
  busqueda: "Buscadores",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  "otras-redes": "Otras redes sociales",
  redes: "Redes sociales sin identificar",
  referido: "Enlaces de otros sitios",
  interno: "Navegación dentro de la web",
});
const rtSocialChannels = ["facebook", "instagram", "tiktok", "otras-redes"];
const rtRegions = Object.freeze({
  AMA: "Amazonas", ANC: "Áncash", APU: "Apurímac", ARE: "Arequipa", AYA: "Ayacucho",
  CAJ: "Cajamarca", CAL: "Callao", CUS: "Cusco", HUV: "Huancavelica", HUC: "Huánuco",
  ICA: "Ica", JUN: "Junín", LAL: "La Libertad", LAM: "Lambayeque", LIM: "Lima",
  LMA: "Lima Metropolitana", LOR: "Loreto", MDD: "Madre de Dios", MOQ: "Moquegua", PAS: "Pasco",
  PIU: "Piura", PUN: "Puno", SAM: "San Martín", TAC: "Tacna", TUM: "Tumbes", UCA: "Ucayali",
});
const rtCountryNames = new Intl.DisplayNames(["es-PE"], { type: "region" });
const rtLimaDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" });
const rtPublicPath = /^(?:\/|\/tours\/[a-z0-9-]{1,96}|\/catalogo\/(?:tours-en-chacas|tours-en-huaraz|salidas-desde-lima)|\/(?:turismo-responsable|politica-de-privacidad|politicas-de-reserva|terminos-y-condiciones))$/;

function rtToday(now = new Date()) {
  const parts = Object.fromEntries(rtLimaDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}

function rtValidDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return false;
  const time = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}

function rtRegion(cf, country) {
  if (country !== "PE") return "";
  const code = String(cf?.regionCode || "").toUpperCase().replace(/^PE-/, "");
  if (Object.hasOwn(rtRegions, code)) return code;
  const plain = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const name = plain(cf?.region);
  if (!name) return "XX";
  if (/^lima (province|region|department)$/.test(name)) return "LIM";
  return Object.keys(rtRegions).find((k) => plain(rtRegions[k]) === name) || "XX";
}

export async function writeStats(request, env, cors, { readJson }) {
  const empty = () => new Response(null, { status: 204, headers: cors });
  if (!env.RIMA_STATS || request.headers.get("Origin") !== PUBLIC_ORIGIN) return empty();
  if (request.headers.get("Sec-GPC") === "1" || request.headers.get("DNT") === "1") return empty();
  const agent = request.headers.get("User-Agent") || "";
  if (/bot|crawler|spider|headless|preview|^whatsapp\/|\(compatible;\s*whatsapp\/|facebookexternalhit/i.test(agent)) return empty();
  if (request.cf?.botManagement?.verifiedBot === true) return empty();
  let body;
  try { body = await readJson(request, 512); } catch { return empty(); }
  if (!body || !["vista", "whatsapp"].includes(body.tipo) || !rtPublicPath.test(body.ruta) || !Object.hasOwn(rtChannels, body.fuente)) return empty();
  const code = String(request.cf?.country || "XX").toUpperCase();
  const country = /^[A-Z]{2}$/.test(code) ? code : "XX";
  const date = rtToday();
  try {
    await env.RIMA_STATS.prepare("INSERT INTO stats_daily(day,path,country,region,channel,views,clicks) VALUES (?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(day,path,country,region,channel) DO UPDATE SET views=views+excluded.views, clicks=clicks+excluded.clicks")
      .bind(date, body.ruta, country, rtRegion(request.cf, country), body.fuente, Number(body.tipo === "vista"), Number(body.tipo === "whatsapp")).run();
  } catch {
    return empty();
  }
  return empty();
}

export async function readStats(url, env, cors, { json }) {
  if (!env.RIMA_STATS) return json({ ok: true, enabled: false }, 200, cors);
  const requested = url.searchParams.get("periodo");
  const custom = requested === "personalizado" || url.searchParams.has("desde") || url.searchParams.has("hasta");
  const period = custom ? "personalizado" : Object.hasOwn(rtStatsPeriods, requested) ? requested : "mes";
  const today = rtToday();
  const end = custom ? url.searchParams.get("hasta") : today;
  const start = custom ? url.searchParams.get("desde") :
    new Date(Date.parse(today + "T00:00:00Z") - (rtStatsPeriods[period] - 1) * 86_400_000).toISOString().slice(0, 10);
  if (custom && (!rtValidDate(start) || !rtValidDate(end) || start > end || end > today)) {
    return json({ ok: false, error: "Elige una fecha inicial y una final válidas, hasta el día de hoy en Perú." }, 400, cors);
  }
  const bound = (query) => env.RIMA_STATS.prepare(query).bind(start, end);
  const all = " FROM stats_daily WHERE day BETWEEN ?1 AND ?2";
  const counts = "COALESCE(SUM(views),0) AS views,COALESCE(SUM(clicks),0) AS clicks";
  try {
    const [total, daily, regions, countries, channels, pages] = await env.RIMA_STATS.batch([
      bound("SELECT " + counts + all),
      bound("SELECT day," + counts + all + " GROUP BY day ORDER BY day"),
      bound("SELECT region," + counts + all + " AND country='PE' GROUP BY region ORDER BY views DESC, clicks DESC LIMIT 30"),
      bound("SELECT country," + counts + all + " GROUP BY country ORDER BY views DESC, clicks DESC LIMIT 12"),
      bound("SELECT channel," + counts + all + " GROUP BY channel ORDER BY views DESC, clicks DESC"),
      bound("SELECT path," + counts + all + " GROUP BY path ORDER BY views DESC, clicks DESC LIMIT 35"),
    ]);
    const reported = new Set(channels.results.map((row) => row.channel));
    const channelRows = { results: [
      ...channels.results,
      ...rtSocialChannels.filter((channel) => !reported.has(channel)).map((channel) => ({ channel, views: 0, clicks: 0 })),
    ] };
    const publicRows = (rows, label) => rows.results.map((row) => ({ label: label(row), views: Number(row.views || 0), clicks: Number(row.clicks || 0) }));
    return json({ ok: true, enabled: true, period, start, end, totals: total.results[0], days: publicRows(daily, (row) => row.day),
      regions: publicRows(regions, (row) => rtRegions[row.region] || "Región no identificada"),
      countries: publicRows(countries, (row) => row.country === "XX" ? "País no identificado" : rtCountryNames.of(row.country)),
      channels: publicRows(channelRows, (row) => rtChannels[row.channel] || "Sin información"),
      pages: publicRows(pages, (row) => row.path),
    }, 200, cors);
  } catch {
    return json({ ok: false, enabled: false, error: "Las estadísticas todavía no están disponibles. El catálogo y las reservas no se ven afectados." }, 503, cors);
  }
}
