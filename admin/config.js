if (location.hostname === "rimaturismoperu.github.io") {
  const destination = new URL(location.href);
  destination.hostname = "rimaturismoperu.com";
  destination.protocol = "https:";
  location.replace(destination.href);
}

// Servicio privado del panel administrativo ya configurado en Cloudflare.
window.RIMA_ADMIN_API = "https://rimaturismo-panel-api.web-rimaturismoperu.workers.dev";
