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
    const params = new URLSearchParams(location.search);
    const medium = (params.get("utm_medium") || "").trim().toLowerCase().replace(/[ _]+/g, "-");
    const networks = [
      ["facebook", ["facebook", "fb", "facebook.com", "fb.com", "fb.me", "fb.watch", "messenger.com", "com.facebook.katana", "com.facebook.lite"]],
      ["instagram", ["instagram", "ig", "instagram.com", "ig.me", "com.instagram.android"]],
      ["tiktok", ["tiktok", "tik-tok", "tik_tok", "tiktok.com", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill"]],
      ["otras-redes", [
        "whatsapp", "youtube", "linkedin", "pinterest", "x", "twitter", "telegram", "reddit", "snapchat", "threads", "bluesky",
        "whatsapp.com", "wa.me", "com.whatsapp", "youtube.com", "youtu.be", "linkedin.com", "lnkd.in", "pinterest.com", "pin.it",
        "x.com", "twitter.com", "t.co", "telegram.org", "t.me", "reddit.com", "snapchat.com", "threads.com", "threads.net", "bsky.app",
      ]],
    ];
    const socialChannel = (value) => networks.find(([, names]) => names.some((name) =>
      value === name || (name.includes(".") && value.endsWith("." + name))
    ))?.[0];
    let referrer;
    try { referrer = document.referrer && new URL(document.referrer); } catch { /* Referencia no disponible. */ }
    const referrerHost = referrer?.hostname || "";
    const explicitSocial = socialChannel((params.get("utm_source") || "").trim().toLowerCase());
    let source = explicitSocial || socialChannel(referrerHost);
    if (!source) {
      if (["social", "organic-social", "paid-social", "social-media", "social-network"].includes(medium)) source = "redes";
      else if (["organic", "search", "paid-search", "cpc", "ppc"].includes(medium)) source = "busqueda";
      else if (referrer?.origin === location.origin) source = "interno";
      else if (/(^|\.)(google\.[a-z]{2,}(?:\.[a-z]{2})?|bing\.com|yahoo\.com|duckduckgo\.com)$/.test(referrerHost)) source = "busqueda";
      else source = referrerHost ? "referido" : "directo";
    }
    const socialChannels = [...networks.map(([channel]) => channel), "redes"];
    const sourceKey = "rima-social-channel";
    try {
      if (socialChannels.includes(source)) sessionStorage.setItem(sourceKey, source);
      else if (source === "interno") {
        const previous = sessionStorage.getItem(sourceKey);
        if (socialChannels.includes(previous)) source = previous;
      } else sessionStorage.removeItem(sourceKey);
    } catch { /* La medición funciona con o sin almacenamiento de sesión. */ }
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
    const trackWhatsApp = (event) => {
      const link = event.target.closest?.('a[href^="https://wa.me/"]');
      if (link && event.isTrusted) track("whatsapp");
    };
    document.addEventListener("click", trackWhatsApp, { capture: true });
    document.addEventListener("auxclick", (event) => {
      if (event.button === 1) trackWhatsApp(event);
    }, { capture: true });
  }
})();
