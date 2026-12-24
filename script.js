(() => {
  if (location.hostname === "rimaturismoperu.github.io") {
    const destination = new URL(location.href);
    destination.hostname = "rimaturismoperu.com";
    destination.protocol = "https:";
    location.replace(destination.href);
    return;
  }

  const menuToggle = document.querySelector(".menu-toggle");
  const navigation = document.querySelector(".main-nav");
  const navigationLinks = document.querySelectorAll(".main-nav a");
  const filterButtons = document.querySelectorAll(".filter-button");
  const tourCards = document.querySelectorAll(".tour-card");
  const year = document.querySelector("#year");

  const closeMenu = () => {
    if (!menuToggle || !navigation) return;
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Abrir menú");
    navigation.classList.remove("is-open");
    document.body.classList.remove("menu-open");
  };

  if (menuToggle && navigation) {
    menuToggle.addEventListener("click", () => {
      const willOpen = menuToggle.getAttribute("aria-expanded") !== "true";
      menuToggle.setAttribute("aria-expanded", String(willOpen));
      menuToggle.setAttribute("aria-label", willOpen ? "Cerrar menú" : "Abrir menú");
      navigation.classList.toggle("is-open", willOpen);
      document.body.classList.toggle("menu-open", willOpen);
    });
    navigationLinks.forEach((link) => link.addEventListener("click", closeMenu));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && menuToggle.getAttribute("aria-expanded") === "true") {
        closeMenu();
        menuToggle.focus();
      }
    });
    document.addEventListener("pointerdown", (event) => {
      if (menuToggle.getAttribute("aria-expanded") === "true" && !navigation.contains(event.target) && !menuToggle.contains(event.target)) closeMenu();
    });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 960) closeMenu();
    });
  }

  filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const selected = button.dataset.filter;
      filterButtons.forEach((item) => {
        const active = item === button;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      tourCards.forEach((card) => {
        const show = selected === "all" || card.dataset.category === selected;
        card.hidden = !show;
        if (show) requestAnimationFrame(() => card.classList.add("is-visible"));
      });
    });
  });

  if (year) year.textContent = new Date().getFullYear();

  document.querySelectorAll("img[data-fallback-src]").forEach((img) => {
    const showFallback = () => {
      const next = img.dataset.fallbackSrc;
      if (!next) return;
      delete img.dataset.fallbackSrc;
      img.dataset.missingImage = "true";
      img.src = next;
    };
    img.addEventListener("error", showFallback, { once: true });
    if (img.complete && img.naturalWidth === 0) showFallback();
  });

  const revealElements = document.querySelectorAll(".reveal");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion || !("IntersectionObserver" in window)) {
    revealElements.forEach((element) => element.classList.add("is-visible"));
  } else {
    const observer = new IntersectionObserver((entries, activeObserver) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        activeObserver.unobserve(entry.target);
      });
    }, { rootMargin: "0px 0px -7% 0px", threshold: 0.07 });
    revealElements.forEach((element) => observer.observe(element));
  }

  const lightbox = document.querySelector("#lightbox");
  const lightboxImage = lightbox?.querySelector("img");
  const lightboxClose = lightbox?.querySelector(".lightbox__close");
  document.querySelectorAll(".js-lightbox").forEach((button) => {
    button.addEventListener("click", () => {
      if (!lightbox || !lightboxImage) return;
      lightboxImage.src = button.querySelector("img")?.currentSrc || button.dataset.image || "";
      lightboxImage.alt = button.dataset.alt || "";
      if (typeof lightbox?.showModal === "function") lightbox.showModal();
      else if (lightboxImage.src) window.location.assign(lightboxImage.src);
    });
  });
  lightboxClose?.addEventListener("click", () => lightbox?.close());
  lightbox?.addEventListener("click", (event) => {
    if (event.target === lightbox) lightbox.close();
  });

  if (location.hostname === "rimaturismoperu.com" && navigator.globalPrivacyControl !== true && navigator.doNotTrack !== "1") {
    const endpoint = "https://rimaturismo-panel-api.web-rimaturismoperu.workers.dev/api/stats/event";
    const trackPath = location.pathname === "/index.html" ? "/" : location.pathname.replace(/\.html$/, "").replace(/\/$/, "") || "/";
    const utm = new URLSearchParams(location.search).get("utm_medium")?.toLowerCase();
    let source = "directo";
    if (["social", "organic_social", "social-media"].includes(utm)) source = "redes";
    else if (["organic", "search", "cpc"].includes(utm)) source = "busqueda";
    else if (document.referrer) {
      try {
        const peer = new URL(document.referrer);
        const name = peer.hostname.toLowerCase();
        if (peer.origin === location.origin) source = "interno";
        else if (/(^|\.)(google\.[a-z.]+|bing\.com|yahoo\.com|duckduckgo\.com)$/.test(name)) source = "busqueda";
        else if (/(^|\.)(facebook\.com|instagram\.com|tiktok\.com|whatsapp\.com|youtube\.com|linkedin\.com|x\.com)$/.test(name)) source = "redes";
        else source = "referido";
      } catch { /* No se guarda ni se envía el referidor completo. */ }
    }
    const track = (tipo) => {
      const payload = JSON.stringify({ tipo, ruta: trackPath, fuente: source });
      if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(endpoint, payload)) return;
      fetch(endpoint, { method: "POST", headers: { "Content-Type": "text/plain" }, body: payload, keepalive: true, credentials: "omit", mode: "cors", referrerPolicy: "no-referrer" }).catch(() => {});
    };
    const trackWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", trackWhenVisible);
      track("vista");
    };
    if (document.visibilityState === "visible") trackWhenVisible();
    else document.addEventListener("visibilitychange", trackWhenVisible);
    document.addEventListener("click", (event) => {
      const link = event.target.closest?.('a[href^="https://wa.me/"]');
      if (link && event.isTrusted) track("whatsapp");
    });
  }
})();
