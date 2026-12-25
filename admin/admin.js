import { buildIndex, buildTour, escapeHtml, formatPhone, frameStyle, HOME_MEDIA, MAX_MEDIA_BYTES, MEDIA_LIMITS, normalizeFrame, slugify } from "../lib/site-builder.js";

(() => {
  "use strict";
  const API = String(window.RIMA_ADMIN_API || "").replace(/\/$/, "");
  const UNCONFIGURED = !API || API.includes("PEGA_AQUI");
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const displayNumber = new Intl.NumberFormat("es-PE");
  const lines = (value) => String(value || "").split("\n").map((item) => item.trim()).filter(Boolean);
  const categoryLabels = { huaylas: "Callejón de Huaylas", conchucos: "Callejón de Conchucos", lima: "Salidas desde Lima" };
  const imageFallback = "../assets/gallery/equipo-chacas.webp";

  let state = null;
  let catalogSha = "";
  let selectedSlug = "";
  const uploads = new Map();
  let storageUsed;
  let storageMaximum = MAX_MEDIA_BYTES;
  let busy = false;

  const loginView = $("#login-view");
  const dashboard = $("#dashboard");
  const loginForm = $("#login-form");
  const loginSubmit = loginForm.querySelector("button[type=submit]");
  const loginMessage = $("#login-message");
  const tourEditor = $("#tour-editor");
  const contactEditor = $("#contact-editor");
  const homeEditor = $("#home-media-editor");
  const statsEditor = $("#stats-editor");
  const passwordEditor = $("#password-editor");
  const recoveryForm = $("#recover-password-form");
  const resetForm = $("#reset-password-form");
  const loadingPanel = $("#loading-panel");
  const publishMessage = $("#publish-message");
  const confirmDialog = $("#confirm-dialog");
  const optionsSearch = $("#option-search");
  const optionButtons = $$("[data-option]");
  const filterOptions = () => {
    const key = slugify(optionsSearch.value);
    let matches = 0;
    for (const button of optionButtons) {
      const visible = key ? slugify(button.textContent + " " + button.dataset.option).includes(key) : true;
      button.classList.toggle("option-filtered", !visible);
      if (visible && !button.hidden) matches++;
    }
    $("#option-empty").hidden = matches > 0;
  };
  optionsSearch.addEventListener("input", filterOptions);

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
    homeEditor.hidden = true;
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

  function renderTourList(filter = "") {
    const term = filter.trim().toLocaleLowerCase("es");
    const list = $("#tour-list");
    list.innerHTML = "";
    state.tours.filter((tour) => tour.name.toLocaleLowerCase("es").includes(term)).forEach((tour) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `tour-item${tour.slug === selectedSlug ? " is-active" : ""}`;
      const cover = tour.images?.[0]?.path ? mediaSource(tour.images[0].path) : imageFallback;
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
    if (scroll && busy) return;
    selectedSlug = slug;
    loadingPanel.hidden = true;
    contactEditor.hidden = true;
    homeEditor.hidden = true;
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
      const src = mediaSource(image.path);
      card.innerHTML = `${index === 0 ? '<span class="cover-badge">Portada</span>' : ""}<img src="${escapeHtml(src)}" alt="${escapeHtml(image.alt || "")}" style="${frameStyle(image.frame)}" /><div class="image-card__info"><input type="text" maxlength="180" value="${escapeHtml(image.alt || "")}" aria-label="Descripción de imagen" /><div class="image-card__actions"><button type="button" data-action="up">↑ Subir</button><button type="button" data-action="down">↓ Bajar</button><button type="button" data-frame>Encuadrar</button><button class="remove" type="button" data-action="remove">Eliminar</button></div></div>`;
      $("input", card).addEventListener("input", (event) => { image.alt = event.target.value; });
      $("[data-frame]", card).addEventListener("click", () =>
        showFrame(image.path, false, image.frame, (frame) => { image.frame = frame; renderImages(); }));
      $$('button[data-action]', card).forEach((button) => button.addEventListener("click", () => moveImage(index, button.dataset.action)));
      list.append(card);
    });
  }

  function moveImage(index, action) {
    const images = currentTour().images;
    if (action === "remove") {
      const [removed] = images.splice(index, 1);
      if (removed) dropUnusedMedia(removed.path);
    } else {
      const target = action === "up" ? index - 1 : index + 1;
      if (target < 0 || target >= images.length) return;
      [images[index], images[target]] = [images[target], images[index]];
    }
    renderImages();
  }

  $("#image-upload").addEventListener("change", (event) => {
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
    try {
      const limit = MEDIA_LIMITS.jpeg;
      const media = files.map((file) => describeFile(file, false, limit));
      checkStorage(media.reduce((sum, item) => sum + item.file.size, 0));
      for (const item of media) {
        tour.images.push({ path: stageMedia(item, tour.slug), alt: tour.name + " – foto " + (tour.images.length + 1) });
      }
      renderImages();
      setMessage(publishMessage, "Fotos listas para encuadrar y revisar en la vista previa.", "success");
    } catch (error) {
      setMessage(publishMessage, error.message, "error");
    } finally {
      event.target.value = "";
    }
  });

  function describeFile(file, video, limit = video ? MEDIA_LIMITS.mp4 : MEDIA_LIMITS.jpeg) {
    const fallback = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4" };
    const type = fallback[file.name.split(".").at(-1)?.toLowerCase()] || file.type;
    const allowed = video ? ["video/mp4"] : ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(type)) throw new Error(video ? "El video debe ser MP4." : "La foto debe ser JPG, PNG o WebP.");
    if (!file.size) throw new Error("El archivo está vacío.");
    if (file.size > limit) throw new Error("El archivo supera los " + limit / 1024 ** 2 + " MiB. El original no se cargó.");
    return { file, type };
  }

  const mediaSource = (path) => uploads.get(path)?.preview || "/" + path;

  function mediaFields(catalog) {
    return [
      ...catalog.tours.flatMap((tour) => [...tour.images.map((image) => [image, "path"]), [tour, "video"]]),
      ...Object.values(catalog.site.homeMedia || {}).flatMap((item) => [[item, "path"], [item, "poster"]]),
    ];
  }

  function dropUnusedMedia(path) {
    const item = uploads.get(path);
    if (!item || mediaFields(state).some(([record, key]) => record[key] === path)) return;
    URL.revokeObjectURL(item.preview);
    uploads.delete(path);
    renderStorage();
  }

  function checkStorage(bytes, replaced = "") {
    if (!Number.isFinite(storageUsed)) return;
    const pending = [...uploads].reduce((sum, [path, item]) => sum + (path === replaced ? 0 : item.file?.size || 0), 0);
    if (storageUsed + pending + bytes > storageMaximum) throw new Error("La carga superaría el límite de 1 GB. Libera espacio antes de añadir el archivo.");
  }

  function stageMedia(item, slug) {
    const id = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
    const extension = item.type.split("/")[1].replace("jpeg", "jpg");
    const path = "assets/uploads/borrador-" + id + "." + extension;
    uploads.set(path, { ...item, slug, id, preview: URL.createObjectURL(item.file) });
    renderStorage();
    return path;
  }

  function renderVideo() {
    const tour = currentTour();
    const preview = $("#tour-video-preview");
    const path = tour?.video;
    preview.hidden = !path;
    $("#remove-video").hidden = !path;
    $("#frame-tour-video").hidden = !path;
    preview.style.cssText = frameStyle(tour?.videoFrame);
    if (path) {
      const next = mediaSource(path);
      if (preview.getAttribute("src") !== next) preview.src = next;
    } else if (preview.hasAttribute("src")) { preview.removeAttribute("src"); preview.load(); }
  }

  function renderStorage(used = storageUsed, maximum = storageMaximum) {
    if (Number.isFinite(used)) storageUsed = used;
    if (Number.isFinite(maximum)) storageMaximum = maximum;
    const pending = [...uploads.values()].reduce((sum, item) => sum + (item.file?.size || 0), 0);
    const mb = (bytes) => displayNumber.format(Math.round(bytes / 100_000) / 10) + " MB";
    const text = Number.isFinite(storageUsed) ? "Almacenamiento usado: " + mb(storageUsed) + " de " + mb(storageMaximum) + "." : "Límite de archivos activos: 1 GB.";
    for (const id of ["#media-usage", "#home-media-usage"]) $(id).textContent = text + (pending ? " Por cargar: " + mb(pending) + "." : "");
  }

  async function refreshStorage() {
    try { const result = await api("/api/storage"); renderStorage(result.usedBytes, result.maximumBytes); } catch { /* El almacenamiento opcional no bloquea el catálogo. */ }
  }

  $("#video-upload").addEventListener("change", (event) => {
    const tour = currentTour();
    const file = event.target.files[0];
    if (busy || !tour || !file) return;
    try {
      const original = describeFile(file, true);
      const oldPath = tour.video;
      checkStorage(file.size, oldPath);
      tour.video = stageMedia(original, tour.slug);
      dropUnusedMedia(oldPath);
      renderVideo();
      setMessage(publishMessage, "Video listo para encuadrar y revisar en la vista previa.", "success");
    } catch (error) { setMessage(publishMessage, error.message, "error"); }
    finally { event.target.value = ""; }
  });

  $("#frame-tour-video").addEventListener("click", () => {
    const tour = currentTour();
    if (tour?.video) showFrame(tour.video, true, tour.videoFrame, (frame) => { tour.videoFrame = frame; renderVideo(); });
  });

  $("#remove-video").addEventListener("click", () => {
    if (busy || !currentTour()) return;
    const tour = currentTour();
    const path = tour.video;
    tour.video = "";
    delete tour.videoFrame;
    dropUnusedMedia(path);
    renderVideo();
    setMessage(publishMessage, "Video retirado. Pulsa “Guardar y publicar” para confirmar.", "success");
  });

  $("#add-tour-button").addEventListener("click", () => {
    if (!state || busy) return;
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
    if (!tour || busy) return;
    const confirmed = await confirmAction("Eliminar experiencia", `Se eliminará “${tour.name}”, su página y sus fotografías cargadas desde el panel. Esta acción se aplicará al publicar.`);
    if (!confirmed) return;
    state.tours = state.tours.filter((item) => item.slug !== tour.slug);
    for (const path of [...tour.images.map((image) => image.path), tour.video]) dropUnusedMedia(path);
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
    if (!state || busy) return;
    selectedSlug = "";
    loadingPanel.hidden = true;
    tourEditor.hidden = true;
    homeEditor.hidden = true;
    statsEditor.hidden = true;
    passwordEditor.hidden = true;
    contactEditor.hidden = false;
    renderTourList($("#tour-search").value);
    ["whatsapp", "whatsappDisplay", "email", "claimsBookUrl"].forEach((name) => { contactEditor.elements[name].value = state.site[name] || ""; });
    setMessage($("#contact-message"));
    showEditor(contactEditor);
  }

  function showEditor(editor) {
    if (window.matchMedia("(max-width:720px)").matches) editor.scrollIntoView({ block: "start" });
    else window.scrollTo({ top: 0 });
  }

  const homeSelect = $("#home-media-select");
  for (const [key, media] of Object.entries(HOME_MEDIA)) homeSelect.add(new Option(media.label, key));
  function selectedHomeMedia() {
    return state.site.homeMedia[homeSelect.value];
  }

  function showHomeMedia() {
    if (!state || busy) return;
    selectedSlug = "";
    loadingPanel.hidden = true;
    tourEditor.hidden = true;
    contactEditor.hidden = true;
    statsEditor.hidden = true;
    passwordEditor.hidden = true;
    homeEditor.hidden = false;
    renderTourList($("#tour-search").value);
    renderHomeMediaForm();
    setMessage($("#home-media-message"));
    showEditor(homeEditor);
  }

  function renderHomeMediaForm() {
    const media = selectedHomeMedia();
    const isVideo = Boolean(media.poster);
    const image = $("#home-photo-preview");
    const video = $("#home-video-preview");
    image.hidden = isVideo;
    video.hidden = !isVideo;
    if (isVideo) {
      const src = mediaSource(media.path);
      if (video.getAttribute("src") !== src) video.src = src;
      video.poster = mediaSource(media.poster);
      video.style.cssText = frameStyle(media.frame);
    } else {
      if (video.hasAttribute("src")) { video.removeAttribute("src"); video.load(); }
      image.src = mediaSource(media.path);
      image.alt = media.alt;
      image.style.cssText = frameStyle(media.frame);
    }
    $("#home-media-alt-label").hidden = isVideo;
    $("#home-media-title-label").hidden = !isVideo;
    $("#home-media-caption-label").hidden = !Object.hasOwn(media, "caption");
    $("#home-poster-label").hidden = !isVideo;
    $("#home-media-alt").value = media.alt || "";
    $("#home-media-title").value = media.title || "";
    $("#home-media-caption").value = media.caption || "";
    $("#home-media-upload").accept = isVideo ? "video/mp4,.mp4" : "image/jpeg,image/png,image/webp";
    $("#home-upload-text").textContent = isVideo ? "Reemplazar video" : "Reemplazar foto";
  }

  $("#home-media-button").addEventListener("click", showHomeMedia);
  homeSelect.addEventListener("change", () => { renderHomeMediaForm(); setMessage($("#home-media-message")); });
  for (const field of ["alt", "title", "caption"]) {
    $("#home-media-" + field).addEventListener("input", (event) => { selectedHomeMedia()[field] = event.target.value; });
  }
  for (const [id, field] of [["#home-media-upload", "path"], ["#home-poster-upload", "poster"]]) {
    $(id).addEventListener("change", (event) => {
      const file = event.target.files[0];
      if (!file || busy) return;
      const media = selectedHomeMedia();
      const message = $("#home-media-message");
      try {
        const original = describeFile(file, field === "path" && Boolean(media.poster));
        const old = media[field];
        checkStorage(file.size, old);
        media[field] = stageMedia(original, "inicio-" + homeSelect.value);
        dropUnusedMedia(old);
        renderHomeMediaForm();
        setMessage(message, "Archivo listo para la vista previa.", "success");
      } catch (error) {
        setMessage(message, error.message, "error");
      } finally { event.target.value = ""; }
    });
  }

  $("#home-frame-button").addEventListener("click", () => {
    const media = selectedHomeMedia();
    showFrame(media.path, Boolean(media.poster), media.frame, (frame) => { media.frame = frame; renderHomeMediaForm(); });
  });
  homeEditor.addEventListener("submit", (event) => { event.preventDefault(); void publish($("#home-media-message")); });

  const frameDialog = $("#frame-dialog");
  const frameForm = $("#frame-form");
  const framePhoto = $("#frame-photo");
  const frameVideo = $("#frame-video");
  const frameValues = () => Object.fromEntries(new FormData(frameForm));
  function updateFrame() {
    const value = frameValues();
    const style = frameStyle(value);
    $(".frame-controls", frameForm).hidden = value.fit === "contain";
    framePhoto.style.cssText = style;
    frameVideo.style.cssText = style;
  }
  function fillFrame(frame) {
    for (const [name, value] of Object.entries(frame)) frameForm.elements[name].value = value;
    updateFrame();
  }
  frameForm.addEventListener("input", updateFrame);
  $("#frame-reset").addEventListener("click", () => fillFrame({ fit: frameForm.elements.fit.value, x: 50, y: 50, zoom: 1 }));
  function showFrame(path, video, frame, apply) {
    if (busy) return;
    framePhoto.hidden = video;
    frameVideo.hidden = !video;
    (video ? frameVideo : framePhoto).src = mediaSource(path);
    fillFrame(normalizeFrame(frame) || { fit: "cover", x: 50, y: 50, zoom: 1 });
    frameDialog.returnValue = "";
    frameDialog.addEventListener("close", () => {
      if (frameDialog.returnValue === "apply") apply(normalizeFrame(frameValues()));
      framePhoto.removeAttribute("src");
      frameVideo.removeAttribute("src");
      if (video) frameVideo.load();
    }, { once: true });
    frameDialog.showModal();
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
      const period = $("#stats-period").value;
      const query = new URLSearchParams({ periodo: period });
      if (period === "personalizado") {
        const start = $("#stats-start");
        const end = $("#stats-end");
        if (!start.value || !end.value || !start.validity.valid || !end.validity.valid || start.value > end.value) {
          setMessage(status, "Elige fechas válidas. La fecha inicial debe ser igual o anterior a la final.", "error");
          return;
        }
        query.set("desde", start.value);
        query.set("hasta", end.value);
      }
      const data = await api("/api/stats?" + query);
      if (requestId !== statsRequest) return;
      if (!data.enabled) { setMessage(status, "Las estadísticas aún no están activadas."); return; }
      $("#counts-views").textContent = displayNumber.format(Number(data.totals?.views || 0));
      $("#counts-clicks").textContent = displayNumber.format(Number(data.totals?.clicks || 0));
      const sections = [["Regiones del Perú", "regions"], ["Páginas y tours", "pages"], ["Cómo llegaron", "channels"], ["Países", "countries"], ["Actividad diaria", "days"]];
      $("#stats-breakdowns").innerHTML = sections.map(([name, key]) => statsTable(name, key, data[key])).join("");
      $("#stats-data").hidden = false;
      setMessage(status, data.start + " a " + data.end + " · hora de Perú");
      if (period !== "personalizado" && !$("#stats-start").value) {
        $("#stats-start").value = data.start;
        $("#stats-end").value = data.end;
      }
    } catch (error) { if (requestId === statsRequest) setMessage(status, error.message, "error"); }
  }

  $("#stats-button").addEventListener("click", () => {
    if (!state || busy) return;
    tourEditor.hidden = true;
    contactEditor.hidden = true;
    homeEditor.hidden = true;
    passwordEditor.hidden = true;
    loadingPanel.hidden = true;
    statsEditor.hidden = false;
    showEditor(statsEditor);
    void refreshStats();
  });
  const statsRange = $("#stats-range");
  $("#stats-period").addEventListener("change", (event) => {
    const custom = event.target.value === "personalizado";
    statsRange.hidden = !custom;
    if (!custom) return void refreshStats();
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date());
    const calendar = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const today = calendar.year + "-" + calendar.month + "-" + calendar.day;
    $("#stats-start").max = today;
    $("#stats-end").max = today;
    statsRequest++;
    $("#stats-data").hidden = true;
    setMessage($("#stats-status"), "Elige las fechas y aplica el período.");
  });
  statsRange.addEventListener("submit", (event) => { event.preventDefault(); void refreshStats(); });
  $("#stats-refresh").addEventListener("click", refreshStats);

  $("#password-settings-button").addEventListener("click", () => {
    if (busy || !state) return;
    loadingPanel.hidden = true;
    tourEditor.hidden = true;
    contactEditor.hidden = true;
    homeEditor.hidden = true;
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

  const contactInputs = contactEditor.elements;
  contactInputs.whatsapp.addEventListener("input", () => {
    const digits = contactInputs.whatsapp.value.replace(/\D/g, "");
    contactInputs.whatsappDisplay.value = digits ? formatPhone(digits) : "";
  });

  function contactDraft() {
    if (!contactEditor.reportValidity()) return null;
    const whatsapp = contactInputs.whatsapp.value.replace(/\D/g, "");
    try {
      if (!/^51\d{9}$/.test(whatsapp)) throw new Error("El WhatsApp debe comenzar con 51 y tener 11 dígitos.");
      const book = new URL(contactInputs.claimsBookUrl.value.trim());
      if (book.protocol !== "https:" || book.username || book.password) throw new Error("Escribe el enlace público del Libro de Reclamaciones con https://.");
      return { whatsapp, whatsappDisplay: formatPhone(whatsapp), claimsBookUrl: book.href, email: contactInputs.email.value.trim().toLowerCase() };
    } catch (error) {
      setMessage($("#contact-message"), error.message, "error");
      return null;
    }
  }

  contactEditor.addEventListener("submit", (event) => {
    event.preventDefault();
    const changes = contactDraft();
    if (changes) void publish($("#contact-message"), changes);
  });

  const previewDialog = $("#preview-dialog");
  const previewFrame = $("#site-preview");
  const previewStatus = $("#preview-status");
  let previewRequest = 0;
  let previewTarget;

  function positionPreview() {
    previewFrame.contentDocument?.querySelector(previewTarget)?.scrollIntoView({ block: "center" });
  }

  function previewSize(size) {
    previewFrame.classList.toggle("is-mobile", size === "mobile");
    for (const button of $$("[data-preview-size]")) button.setAttribute("aria-pressed", String(button.dataset.previewSize === size));
    requestAnimationFrame(positionPreview);
  }
  for (const button of $$("[data-preview-size]")) button.addEventListener("click", () => previewSize(button.dataset.previewSize));
  previewDialog.addEventListener("close", () => { previewRequest++; previewFrame.onload = null; previewFrame.removeAttribute("srcdoc"); });

  function preparePreviewDocument(html, path, stylesheet) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    for (const element of doc.querySelectorAll('script,base,link[rel="preload"]')) element.remove();
    const base = doc.createElement("base");
    base.href = new URL(path, location.origin).href;
    doc.head.prepend(base);
    if (stylesheet) doc.querySelector('link[rel="stylesheet"]')?.setAttribute("href", stylesheet);

    for (const element of doc.querySelectorAll("[src], [poster]")) {
      for (const attribute of ["src", "poster"]) {
        const value = element.getAttribute(attribute);
        if (!value) continue;
        const url = new URL(value, base.href);
        if (url.origin !== location.origin) continue;
        const local = uploads.get(url.pathname.slice(1));
        if (local) element.setAttribute(attribute, local.preview);
      }
    }
    for (const video of doc.querySelectorAll("video")) video.preload = "none";
    return "<!doctype html>" + doc.documentElement.outerHTML;
  }

  async function showPreview(kind) {
    if (!state || busy) return;
    const contact = kind === "contact" ? contactDraft() : null;
    if (kind === "contact" && !contact) return;
    const draft = structuredClone(state);
    if (contact) Object.assign(draft.site, contact);
    const tour = draft.tours.find((item) => item.slug === selectedSlug);
    const showTour = kind === "tour" && tour;
    const path = showTour ? "/tours/" + tour.slug : "/";
    const key = homeSelect.value;
    previewTarget = kind === "contact" ? "#contacto" : kind === "media" ?
      `[data-home-photo="${key}"], [data-home-player="${key}"]` : ".detail-hero";
    const serial = ++previewRequest;
    previewStatus.textContent = "Preparando la vista previa…";
    previewDialog.showModal();
    previewSize("desktop");
    try {
      const result = await fetch("/", { cache: "no-cache" });
      if (!result.ok) throw new Error("No se pudo cargar la plantilla de la página de inicio.");
      const template = await result.text();
      const stylesheet = new DOMParser().parseFromString(template, "text/html")
        .querySelector('link[rel="stylesheet"]')?.getAttribute("href");
      const html = showTour ? buildTour(tour, draft) : buildIndex(template, draft);
      if (serial !== previewRequest) return;
      previewFrame.onload = () => {
        const doc = previewFrame.contentDocument;
        doc?.addEventListener("click", (event) => { if (event.target.closest?.("a")) event.preventDefault(); });
        positionPreview();
      };
      previewFrame.srcdoc = preparePreviewDocument(html, path, stylesheet);
      previewStatus.textContent = "Cambios pendientes de publicación.";
    } catch (error) {
      if (serial === previewRequest) previewStatus.textContent = error.message;
    }
  }
  for (const button of $$("[data-preview]")) button.addEventListener("click", () => void showPreview(button.dataset.preview));

  async function uploadDrafts(draft, message) {
    const fields = mediaFields(draft);
    const pending = [...uploads].filter(([path, item]) => item.file && fields.some(([record, key]) => record[key] === path));
    for (const [index, [path, item]] of pending.entries()) {
      setMessage(message, "Cargando archivo original " + (index + 1) + " de " + pending.length + "…");
      const query = new URLSearchParams({ tour: item.slug, name: item.file.name, id: item.id });
      const result = await api("/api/media?" + query, { method: "POST", headers: { "Content-Type": item.type }, body: item.file });
      for (const [record, key] of [...fields, ...mediaFields(state)]) if (record[key] === path) record[key] = result.path;
      uploads.delete(path);
      uploads.set(result.path, { preview: item.preview });
      renderStorage(result.usedBytes, result.maximumBytes);
    }
  }

  async function publish(messageElement, contact = null) {
    if (busy) return;
    const confirmed = await confirmAction("Publicar cambios", "La página pública se actualizará automáticamente. Puede tardar entre 1 y 5 minutos en verse.");
    if (!confirmed) return;
    const draft = structuredClone(state);
    if (contact) Object.assign(draft.site, contact);
    const renamed = finalizeNewTourSlugs(draft);
    busy = true;
    const controls = $$(".workspace input:enabled, .workspace select:enabled, .workspace textarea:enabled, .workspace button:enabled");
    controls.forEach((control) => { control.disabled = true; });
    setMessage(messageElement, "Guardando y publicando...");
    try {
      await uploadDrafts(draft, messageElement);
      draft.tours.forEach((tour, index) => { tour.order = index + 1; });
      setMessage(messageElement, "Publicando los cambios…");
      const result = await api("/api/publish", { method: "POST", body: JSON.stringify({ state: draft, catalogSha }) });
      state = result.state;
      catalogSha = result.catalogSha || "";
      if (renamed.has(selectedSlug)) selectedSlug = renamed.get(selectedSlug);
      for (const path of uploads.keys()) dropUnusedMedia(path);
      renderTourList();
      if (selectedSlug && !tourEditor.hidden) fillTourForm();
      if (!homeEditor.hidden) renderHomeMediaForm();
      void refreshStorage();
      setMessage(messageElement, "¡Listo! Cambios enviados. La página se actualizará en 1 a 5 minutos.", "success");
    } catch (error) {
      setMessage(messageElement, error.message, "error");
    } finally {
      busy = false;
      controls.forEach((control) => { control.disabled = false; });
    }
  }

  function finalizeNewTourSlugs(draft) {
    const renamed = new Map();
    const used = new Set(draft.tours.map((tour) => tour.slug));
    draft.tours.forEach((tour) => {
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
      renamed.set(oldSlug, next);
    });
    return renamed;
  }

  if (!UNCONFIGURED) {
    void api("/api/password/status").then(({ canChange, canRecover }) => {
      $("#forgot-password").hidden = !canRecover;
      $("#password-settings-button").hidden = !canChange;
      filterOptions();
    }).catch(() => {});
    if (!resetToken && sessionStorage.getItem("rima_admin_token")) openDashboard();
  }
})();
