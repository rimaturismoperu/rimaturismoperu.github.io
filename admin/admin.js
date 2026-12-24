(() => {
  "use strict";
  const API = String(window.RIMA_ADMIN_API || "").replace(/\/$/, "");
  const UNCONFIGURED = !API || API.includes("PEGA_AQUI");
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const megabyte = 1024 * 1024;
  const displayNumber = new Intl.NumberFormat("es-PE");
  const lines = (value) => String(value || "").split("\n").map((item) => item.trim()).filter(Boolean);
  const slugify = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  const categoryLabels = { huaylas: "Callejón de Huaylas", conchucos: "Callejón de Conchucos", lima: "Salidas desde Lima" };
  const imageFallback = "../assets/gallery/equipo-chacas.webp";

  let state = null;
  let catalogSha = "";
  let selectedSlug = "";
  let uploads = new Map();
  let busy = false;

  const loginView = $("#login-view");
  const dashboard = $("#dashboard");
  const loginForm = $("#login-form");
  const loginSubmit = loginForm.querySelector("button[type=submit]");
  const loginMessage = $("#login-message");
  const tourEditor = $("#tour-editor");
  const contactEditor = $("#contact-editor");
  const statsEditor = $("#stats-editor");
  const passwordEditor = $("#password-editor");
  const recoveryForm = $("#recover-password-form");
  const resetForm = $("#reset-password-form");
  const loadingPanel = $("#loading-panel");
  const publishMessage = $("#publish-message");
  const confirmDialog = $("#confirm-dialog");

  if (UNCONFIGURED) {
    $("#setup-warning").hidden = false;
    loginSubmit.disabled = true;
  }

  const setMessage = (element, text = "", type = "") => {
    element.textContent = text;
    element.className = `form-message${type ? ` is-${type}` : ""}`;
  };

  async function api(path, options = {}) {
    const token = sessionStorage.getItem("rima_admin_token");
    const publicAccess = ["/api/login", "/api/password/status", "/api/password/recovery", "/api/password/reset"].includes(path);
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (token && !publicAccess) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${API}${path}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && !publicAccess) logout(false);
      throw new Error(data.error || "No fue posible completar la operación.");
    }
    return data;
  }

  const passwordInput = $("#login-password");
  const visibility = $("#password-visibility");
  visibility.addEventListener("click", () => {
    const show = passwordInput.type === "password";
    passwordInput.type = show ? "text" : "password";
    visibility.textContent = show ? "Ocultar" : "Mostrar";
    visibility.setAttribute("aria-pressed", String(show));
    visibility.setAttribute("aria-label", show ? "Ocultar contraseña" : "Mostrar contraseña");
  });

  const resetToken = new URLSearchParams(location.hash.slice(1)).get("restablecer") || "";
  if (resetToken) {
    history.replaceState(null, "", location.pathname + location.search);
    loginForm.hidden = true;
    resetForm.hidden = false;
    resetForm.elements.password.focus();
  }

  $("#forgot-password").addEventListener("click", () => {
    recoveryForm.elements.email.value = $("#login-email").value;
    loginForm.hidden = true;
    recoveryForm.hidden = false;
    recoveryForm.elements.email.focus();
  });
  $$("[data-back-to-login]").forEach((button) => button.addEventListener("click", () => location.reload()));

  recoveryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = recoveryForm.querySelector("button[type=submit]");
    const message = $("#recovery-message");
    button.disabled = true;
    try {
      await api("/api/password/recovery", { method: "POST", body: JSON.stringify({ email: recoveryForm.elements.email.value }) });
      setMessage(message, "Si el correo corresponde a la cuenta, recibirás un enlace válido por 15 minutos.", "success");
    } catch (error) {
      setMessage(message, error.message, "error");
    } finally {
      button.disabled = false;
    }
  });

  function confirmedPassword(form, message) {
    const password = form.elements.password.value;
    if (password === form.elements.confirmation.value) return password;
    setMessage(message, "Las contraseñas nuevas no coinciden.", "error");
    return null;
  }

  resetForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = $("#reset-message");
    const password = confirmedPassword(resetForm, message);
    if (password === null) return;
    const button = resetForm.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await api("/api/password/reset", { method: "POST", body: JSON.stringify({ token: resetToken, password }) });
      sessionStorage.removeItem("rima_admin_token");
      resetForm.reset();
      resetForm.hidden = true;
      loginForm.hidden = false;
      setMessage(loginMessage, "Contraseña actualizada. Ingresa con la nueva clave.", "success");
      $("#login-email").focus();
    } catch (error) {
      setMessage(message, error.message, "error");
    } finally {
      button.disabled = false;
    }
  });

  function logout(reload = true) {
    sessionStorage.removeItem("rima_admin_token");
    if (reload) location.reload();
    else { dashboard.hidden = true; loginView.hidden = false; }
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (UNCONFIGURED || busy) return;
    setMessage(loginMessage, "Verificando acceso...");
    busy = true;
    loginSubmit.disabled = true;
    try {
      const result = await api("/api/login", { method: "POST", body: JSON.stringify({ email: $("#login-email").value.trim(), password: $("#login-password").value }) });
      sessionStorage.setItem("rima_admin_token", result.token);
      $("#login-password").value = "";
      await openDashboard();
    } catch (error) {
      setMessage(loginMessage, error.message, "error");
    } finally {
      busy = false;
      loginSubmit.disabled = false;
    }
  });

  $("#logout-button").addEventListener("click", () => logout());

  async function openDashboard() {
    loginView.hidden = true;
    dashboard.hidden = false;
    loadingPanel.hidden = false;
    tourEditor.hidden = true;
    contactEditor.hidden = true;
    statsEditor.hidden = true;
    passwordEditor.hidden = true;
    try {
      const result = await api("/api/content");
      state = result.state;
      catalogSha = result.catalogSha || "";
      $("#admin-email-label").textContent = result.adminEmail || "Administrador";
      selectedSlug = state.tours[0]?.slug || "";
      renderTourList();
      if (selectedSlug) selectTour(selectedSlug);
      else showContactSettings();
      void refreshStorage();
    } catch (error) {
      loadingPanel.innerHTML = `<p>${escapeHtml(error.message)}</p>`;
    }
  }

  function escapeHtml(value) {
    const node = document.createElement("div");
    node.textContent = String(value || "");
    return node.innerHTML;
  }

  function renderTourList(filter = "") {
    const term = filter.trim().toLocaleLowerCase("es");
    const list = $("#tour-list");
    list.innerHTML = "";
    state.tours.filter((tour) => tour.name.toLocaleLowerCase("es").includes(term)).forEach((tour) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `tour-item${tour.slug === selectedSlug ? " is-active" : ""}`;
      const cover = tour.images?.[0]?.path ? `../${tour.images[0].path}` : imageFallback;
      button.innerHTML = `<span class="tour-item__thumb"><img src="${escapeHtml(cover)}" alt="" /></span><span class="tour-item__copy"><strong>${escapeHtml(tour.name)}</strong><small>${escapeHtml(categoryLabels[tour.category] || "Experiencia")}</small></span>`;
      button.addEventListener("click", () => selectTour(tour.slug, true));
      list.append(button);
    });
  }

  $("#tour-search").addEventListener("input", (event) => renderTourList(event.target.value));

  function currentTour() {
    return state.tours.find((tour) => tour.slug === selectedSlug);
  }

  function selectTour(slug, scroll = false) {
    selectedSlug = slug;
    loadingPanel.hidden = true;
    contactEditor.hidden = true;
    statsEditor.hidden = true;
    passwordEditor.hidden = true;
    tourEditor.hidden = false;
    renderTourList($("#tour-search").value);
    fillTourForm();
    if (scroll) showEditor(tourEditor);
  }

  function fillTourForm() {
    const tour = currentTour();
    if (!tour) return;
    $("#editor-title").textContent = tour.name;
    $("#tour-slug").textContent = "/tours/" + tour.slug;
    const values = {
      name: tour.name, category: tour.category, type: tour.type, duration: tour.duration,
      cardDescription: tour.cardDescription, seoDescription: tour.seoDescription, description: tour.description, schedule: tour.schedule, videoTitle: tour.videoTitle,
      difficulty: tour.difficulty, priceLabel: tour.priceLabel, priceDetail: tour.priceDetail,
      highlights: (tour.highlights || []).join("\n"), includes: (tour.includes || []).join("\n"),
      notIncludes: (tour.notIncludes || []).join("\n"), bring: (tour.bring || []).join("\n"),
    };
    Object.entries(values).forEach(([name, value]) => { tourEditor.elements[name].value = value || ""; });
    tourEditor.elements.showPrice.checked = tour.showPrice !== false;
    togglePriceFields();
    renderImages();
    renderVideo();
    setMessage(publishMessage);
  }

  function syncTourFromForm() {
    const tour = currentTour();
    if (!tour) return;
    ["name", "category", "type", "duration", "cardDescription", "seoDescription", "description", "schedule", "difficulty", "priceLabel", "priceDetail", "videoTitle"].forEach((name) => { tour[name] = tourEditor.elements[name].value.trim(); });
    ["highlights", "includes", "notIncludes", "bring"].forEach((name) => { tour[name] = lines(tourEditor.elements[name].value); });
    tour.showPrice = tourEditor.elements.showPrice.checked;
    tour.categoryLabel = categoryLabels[tour.category];
    $("#editor-title").textContent = tour.name || "Nueva experiencia";
  }

  tourEditor.addEventListener("input", (event) => {
    syncTourFromForm();
    if (event.target.name === "showPrice") togglePriceFields();
  });

  function togglePriceFields() {
    $("#price-fields").hidden = !tourEditor.elements.showPrice.checked;
  }

  function renderImages() {
    const tour = currentTour();
    const list = $("#image-list");
    list.innerHTML = "";
    (tour.images || []).forEach((image, index) => {
      const card = document.createElement("article");
      card.className = "image-card";
      const src = uploads.get(image.path)?.preview || `../${image.path}`;
      card.innerHTML = `${index === 0 ? '<span class="cover-badge">Portada</span>' : ""}<img src="${escapeHtml(src)}" alt="${escapeHtml(image.alt || "")}" /><div class="image-card__info"><input type="text" maxlength="180" value="${escapeHtml(image.alt || "")}" aria-label="Descripción de imagen" /><div class="image-card__actions"><button type="button" data-action="up">↑ Subir</button><button type="button" data-action="down">↓ Bajar</button><button class="remove" type="button" data-action="remove">Eliminar</button></div></div>`;
      $("input", card).addEventListener("input", (event) => { image.alt = event.target.value; });
      $$('button[data-action]', card).forEach((button) => button.addEventListener("click", () => moveImage(index, button.dataset.action)));
      list.append(card);
    });
  }

  function moveImage(index, action) {
    const images = currentTour().images;
    if (action === "remove") {
      const [removed] = images.splice(index, 1);
      if (removed && uploads.has(removed.path)) { URL.revokeObjectURL(uploads.get(removed.path).preview); uploads.delete(removed.path); }
    } else {
      const target = action === "up" ? index - 1 : index + 1;
      if (target < 0 || target >= images.length) return;
      [images[index], images[target]] = [images[target], images[index]];
    }
    renderImages();
  }

  $("#image-upload").addEventListener("change", async (event) => {
    if (busy || !currentTour()) return;
    const tour = currentTour();
    const available = 8 - (tour.images?.length || 0);
    const files = [...event.target.files];
    if (!files.length) {
      setMessage(publishMessage, available ? "Selecciona una fotografía válida." : "Esta experiencia ya tiene el máximo de 8 fotografías.", "error");
      return;
    }
    if (files.length > available) {
      event.target.value = "";
      setMessage(publishMessage, "Puedes añadir " + Math.max(0, available) + " foto(s) sin superar el máximo de 8.", "error");
      return;
    }
    busy = true;
    event.target.disabled = true;
    setMessage(publishMessage, "Subiendo las fotografías originales...");
    try {
      for (const [index, file] of files.entries()) {
        setMessage(publishMessage, "Guardando foto " + (index + 1) + " de " + files.length + " …");
        const result = await sendMedia(file, tour.slug, false);
        tour.images.push({ path: result.path, alt: tour.name + " – foto " + (tour.images.length + 1) });
        uploads.set(result.path, { preview: URL.createObjectURL(file) });
        renderImages();
      }
      setMessage(publishMessage, `${files.length} fotografía(s) lista(s). Pulsa “Guardar y publicar” para mostrarlas en la web.`, "success");
    } catch (error) {
      setMessage(publishMessage, error.message, "error");
    } finally {
      busy = false;
      event.target.disabled = false;
      event.target.value = "";
    }
  });

  async function sendMedia(file, slug, video) {
    const fallback = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4" };
    const type = fallback[file.name.split(".").at(-1)?.toLowerCase()] || file.type;
    const allowed = video ? ["video/mp4"] : ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(type)) throw new Error(video ? "El video debe ser MP4." : "La foto debe ser JPG, PNG o WebP.");
    const limit = video ? 10 : 4;
    if (!file.size || file.size > limit * megabyte) throw new Error("El archivo está vacío o supera los " + limit + " MiB. No se cambió su calidad.");
    const query = new URLSearchParams({ tour: slug, name: file.name });
    const result = await api("/api/media?" + query, { method: "POST", headers: { "Content-Type": type }, body: file });
    renderStorage(result.usedBytes, result.maximumBytes);
    return result;
  }

  function renderVideo() {
    const tour = currentTour();
    const preview = $("#tour-video-preview");
    const path = tour?.video;
    preview.hidden = !path;
    $("#remove-video").hidden = !path;
    if (path) {
      const next = uploads.get(path)?.preview || "/" + path;
      if (preview.getAttribute("src") !== next) preview.src = next;
    } else if (preview.hasAttribute("src")) { preview.removeAttribute("src"); preview.load(); }
  }

  function renderStorage(used, maximum) {
    if (!Number.isFinite(used) || !Number.isFinite(maximum)) return;
    $("#media-usage").textContent = "Archivos activos: " + displayNumber.format(Math.round(used / 1_000_000)) + " MB de " + displayNumber.format(maximum / 1_000_000) + " MB.";
  }

  async function refreshStorage() {
    try { const result = await api("/api/storage"); renderStorage(result.usedBytes, result.maximumBytes); } catch { /* El almacenamiento opcional no bloquea el catálogo. */ }
  }

  $("#video-upload").addEventListener("change", async (event) => {
    const tour = currentTour();
    const file = event.target.files[0];
    if (busy || !tour || !file) return;
    busy = true;
    event.target.disabled = true;
    setMessage(publishMessage, "Subiendo el MP4 original…");
    try {
      const result = await sendMedia(file, tour.slug, true);
      tour.video = result.path;
      uploads.set(result.path, { preview: URL.createObjectURL(file) });
      renderVideo();
      setMessage(publishMessage, "Video listo. Pulsa “Guardar y publicar” para mostrarlo en este tour.", "success");
    } catch (error) { setMessage(publishMessage, error.message, "error"); }
    finally { busy = false; event.target.disabled = false; event.target.value = ""; }
  });

  $("#remove-video").addEventListener("click", () => {
    if (busy || !currentTour()) return;
    currentTour().video = "";
    renderVideo();
    setMessage(publishMessage, "Video retirado. Pulsa “Guardar y publicar” para confirmar.", "success");
  });

  $("#add-tour-button").addEventListener("click", () => {
    if (state.tours.length >= 28) {
      alert("El panel admite hasta 28 experiencias para mantenerse dentro del plan gratuito.");
      return;
    }
    let slug = `nueva-experiencia-${Date.now().toString().slice(-6)}`;
    while (state.tours.some((tour) => tour.slug === slug)) slug += "-2";
    state.tours.push({ id: slug, slug, order: state.tours.length + 1, name: "Nueva experiencia", category: "conchucos", categoryLabel: categoryLabels.conchucos, type: "Experiencia turística", cardDescription: "", description: "", seoDescription: "", duration: "Full day", schedule: "Horario por confirmar", difficulty: "Consultar", showPrice: true, priceLabel: "Tarifa del tour: consultar", priceDetail: "", highlights: [], includes: [], notIncludes: [], bring: [], images: [], video: "", videoTitle: "" });
    selectTour(slug, true);
  });

  $("#delete-tour-button").addEventListener("click", async () => {
    const tour = currentTour();
    if (!tour) return;
    const confirmed = await confirmAction("Eliminar experiencia", `Se eliminará “${tour.name}”, su página y sus fotografías cargadas desde el panel. Esta acción se aplicará al publicar.`);
    if (!confirmed) return;
    for (const path of [...(tour.images || []).map((image) => image.path), tour.video]) {
      if (uploads.has(path)) { URL.revokeObjectURL(uploads.get(path).preview); uploads.delete(path); }
    }
    state.tours = state.tours.filter((item) => item.slug !== tour.slug);
    selectedSlug = state.tours[0]?.slug || "";
    renderTourList();
    if (selectedSlug) selectTour(selectedSlug); else showContactSettings();
    setMessage(publishMessage, "Tour retirado. Pulsa “Guardar y publicar” en cualquier sección para confirmar.", "success");
  });

  function confirmAction(title, text) {
    if (typeof confirmDialog.showModal !== "function") return Promise.resolve(window.confirm(title + "\n\n" + text));
    $("#confirm-title").textContent = title;
    $("#confirm-text").textContent = text;
    confirmDialog.showModal();
    return new Promise((resolve) => confirmDialog.addEventListener("close", () => resolve(confirmDialog.returnValue === "confirm"), { once: true }));
  }

  tourEditor.addEventListener("submit", async (event) => {
    event.preventDefault();
    syncTourFromForm();
    const tour = currentTour();
    if (!tour.name || !tour.cardDescription || !tour.description) return setMessage(publishMessage, "Completa el nombre y las dos descripciones antes de publicar.", "error");
    await publish(publishMessage);
  });

  $("#contact-settings-button").addEventListener("click", showContactSettings);

  function showContactSettings() {
    selectedSlug = "";
    loadingPanel.hidden = true;
    tourEditor.hidden = true;
    statsEditor.hidden = true;
    passwordEditor.hidden = true;
    contactEditor.hidden = false;
    renderTourList($("#tour-search").value);
    ["whatsapp", "whatsappDisplay", "email"].forEach((name) => { contactEditor.elements[name].value = state.site[name] || ""; });
    setMessage($("#contact-message"));
    showEditor(contactEditor);
  }

  function showEditor(editor) {
    if (window.matchMedia("(max-width:720px)").matches) editor.scrollIntoView({ block: "start" });
    else window.scrollTo({ top: 0 });
  }

  function statsTable(title, kind, rows) {
    const safeRows = Array.isArray(rows) ? rows : [];
    const label = (row) => kind === "pages" && row.startsWith("/tours/") ? (state?.tours.find((tour) => "/tours/" + tour.slug === row)?.name || row) : kind === "pages" && row === "/" ? "Inicio" : row;
    const lines = safeRows.map((row) => "<tr><td>" + escapeHtml(label(String(row.label || ""))) + "</td><td>" + displayNumber.format(Number(row.views || 0)) + "</td><td>" + displayNumber.format(Number(row.clicks || 0)) + "</td></tr>").join("");
    return '<section class="stats-block"><h2>' + title + '</h2>' + (lines ? '<div class="stats-block__table"><table><thead><tr><th scope="col">Detalle</th><th scope="col">Vistas</th><th scope="col">Clics</th></tr></thead><tbody>' + lines + '</tbody></table></div>' : '<p class="field-help">Sin actividad en este período.</p>') + "</section>";
  }

  let statsRequest = 0;
  async function refreshStats() {
    const requestId = ++statsRequest;
    const status = $("#stats-status");
    $("#stats-data").hidden = true;
    setMessage(status, "Cargando estadísticas…");
    try {
      const data = await api("/api/stats?periodo=" + encodeURIComponent($("#stats-period").value));
      if (requestId !== statsRequest) return;
      if (!data.enabled) { setMessage(status, "Las estadísticas aún no están activadas."); return; }
      $("#counts-views").textContent = displayNumber.format(Number(data.totals?.views || 0));
      $("#counts-clicks").textContent = displayNumber.format(Number(data.totals?.clicks || 0));
      const sections = [["Regiones del Perú", "regions"], ["Páginas y tours", "pages"], ["Cómo llegaron", "channels"], ["Países", "countries"], ["Actividad diaria", "days"]];
      $("#stats-breakdowns").innerHTML = sections.map(([name, key]) => statsTable(name, key, data[key])).join("");
      $("#stats-data").hidden = false;
      setMessage(status, data.start + " a " + data.end + " · hora de Perú");
    } catch (error) { if (requestId === statsRequest) setMessage(status, error.message, "error"); }
  }

  $("#stats-button").addEventListener("click", () => {
    if (!state) return;
    tourEditor.hidden = true;
    contactEditor.hidden = true;
    passwordEditor.hidden = true;
    loadingPanel.hidden = true;
    statsEditor.hidden = false;
    showEditor(statsEditor);
    void refreshStats();
  });
  $("#stats-period").addEventListener("change", refreshStats);
  $("#stats-refresh").addEventListener("click", refreshStats);

  $("#password-settings-button").addEventListener("click", () => {
    if (busy || !state) return;
    loadingPanel.hidden = true;
    tourEditor.hidden = true;
    contactEditor.hidden = true;
    statsEditor.hidden = true;
    passwordEditor.hidden = false;
    setMessage($("#change-password-message"));
    showEditor(passwordEditor);
    passwordEditor.elements.currentPassword.focus();
  });

  passwordEditor.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const message = $("#change-password-message");
    const password = confirmedPassword(passwordEditor, message);
    if (password === null) return;
    const button = passwordEditor.querySelector("button[type=submit]");
    busy = true;
    button.disabled = true;
    try {
      const result = await api("/api/password/change", { method: "POST",
        body: JSON.stringify({ currentPassword: passwordEditor.elements.currentPassword.value, password }) });
      sessionStorage.setItem("rima_admin_token", result.token);
      passwordEditor.reset();
      setMessage(message, "Tu contraseña fue actualizada.", "success");
    } catch (error) {
      setMessage(message, error.message, "error");
    } finally {
      busy = false;
      button.disabled = false;
    }
  });

  contactEditor.addEventListener("submit", async (event) => {
    event.preventDefault();
    const digits = contactEditor.elements.whatsapp.value.replace(/\D/g, "");
    if (digits.length < 10 || !contactEditor.elements.email.validity.valid) return setMessage($("#contact-message"), "Revisa el número de WhatsApp y el correo.", "error");
    state.site.whatsapp = digits;
    state.site.whatsappDisplay = contactEditor.elements.whatsappDisplay.value.trim();
    state.site.email = contactEditor.elements.email.value.trim().toLowerCase();
    await publish($("#contact-message"));
  });

  async function publish(messageElement) {
    if (busy) return;
    const confirmed = await confirmAction("Publicar cambios", "La página pública se actualizará automáticamente. Puede tardar entre 1 y 5 minutos en verse.");
    if (!confirmed) return;
    finalizeNewTourSlugs();
    busy = true;
    $$("button[type='submit']").forEach((button) => { button.disabled = true; });
    setMessage(messageElement, "Guardando y publicando...");
    try {
      state.tours.forEach((tour, index) => { tour.order = index + 1; });
      const result = await api("/api/publish", { method: "POST", body: JSON.stringify({ state, catalogSha }) });
      state = result.state;
      catalogSha = result.catalogSha || "";
      for (const item of uploads.values()) URL.revokeObjectURL(item.preview);
      uploads = new Map();
      renderTourList();
      if (selectedSlug && !tourEditor.hidden) fillTourForm();
      void refreshStorage();
      setMessage(messageElement, "¡Listo! Cambios enviados. La página se actualizará en 1 a 5 minutos.", "success");
    } catch (error) {
      setMessage(messageElement, error.message, "error");
    } finally {
      busy = false;
      $$("button[type='submit']").forEach((button) => { button.disabled = false; });
    }
  }

  function finalizeNewTourSlugs() {
    const used = new Set(state.tours.map((tour) => tour.slug));
    state.tours.forEach((tour) => {
      if (!/^nueva-experiencia-\d+(?:-2)*$/.test(tour.slug)) return;
      const oldSlug = tour.slug;
      used.delete(oldSlug);
      const base = slugify(tour.name) || "experiencia";
      let next = base;
      let suffix = 2;
      while (used.has(next)) next = `${base}-${suffix++}`;

      tour.slug = next;
      tour.id = next;
      used.add(next);
      if (selectedSlug === oldSlug) selectedSlug = next;
    });
  }

  if (!UNCONFIGURED) {
    void api("/api/password/status").then(({ canChange, canRecover }) => {
      $("#forgot-password").hidden = !canRecover;
      $("#password-settings-button").hidden = !canChange;
    }).catch(() => {});
    if (!resetToken && sessionStorage.getItem("rima_admin_token")) openDashboard();
  }
})();
