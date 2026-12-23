"use strict";

(() => {
  const DB = firebaseConfig.databaseURL + "/visionfundCompanion";
  const byId = id => document.getElementById(id);
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  let photos = {}, backups = {}, selected = null, busy = false, invoiceId = null, pendingInvoice = null;
  const config = () => JSON.parse(localStorage.getItem("vf-photo-config") || "{}");
  const message = text => { byId("companion-message").textContent = text; };
  const mxDate = date => new Intl.DateTimeFormat("es-MX", {timeZone:"America/Mexico_City", dateStyle:"medium", timeStyle:"short"}).format(date);
  const mxParts = date => Object.fromEntries(new Intl.DateTimeFormat("en-CA", {timeZone:"America/Mexico_City", year:"numeric", month:"2-digit", day:"2-digit"}).formatToParts(date).map(p => [p.type,p.value]));
  const dateKey = date => { const p = mxParts(date); return `${p.year}-${p.month}-${p.day}`; };
  async function json(url, options = {}) {
    const response = await fetch(url, {...options, cache:"no-store", signal:AbortSignal.timeout(30000)});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || data.error || "No se pudo completar la operación.");
    return data;
  }
  async function api(action, payload = {}) {
    return json("/api/media", {method:"POST", headers:{"Content-Type":"application/json", "Authorization":"Bearer " + (config().accessKey || "")}, body:JSON.stringify({action, ...payload})});
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function countdown() {
    const now = new Date(), p = mxParts(now), today = dateKey(now), month = today.slice(0, 7);
    const complete = Object.values(photos).some(r => r.kind === "dashboard" && r.dateKey?.startsWith(month));
    const due = `${month}-10`;
    let text;
    if (complete) text = "Foto de este mes guardada · recuerda enviarla";
    else if (Number(p.day) > 10) text = "Foto del tablero pendiente desde el día 10";
    else if (Number(p.day) === 10) text = "Hoy toca enviar la foto del tablero";
    else text = `Faltan ${10 - Number(p.day)} días para la foto del tablero`;
    byId("dashboard-countdown").textContent = text;
    byId("dashboard-countdown").dataset.due = due;
    const latest = Object.values(backups).sort((a,b) => b.createdAt.localeCompare(a.createdAt))[0];
    byId("backup-countdown").textContent = latest ? `Último respaldo: ${mxDate(new Date(latest.createdAt))}. Próximo en ${Math.max(0, Math.ceil((new Date(latest.nextAt || (new Date(latest.createdAt).getTime() + 864000000)).getTime() - now.getTime()) / 86400000))} días.` : "Respaldo automático pendiente de configurar en Vercel.";
  }
  async function load() {
    try {
      const data = await Promise.all([json(DB + "/photos.json"), json(DB + "/backups.json")]);
      photos = data[0] || {}; backups = data[1] || {};
      renderGallery(); decorateInvoices(); countdown();
    } catch { message("No se pudieron consultar las fotos. Los registros de gasolina siguen en su apartado. Reintenta con Actualizar fotos."); }
  }
  function renderGallery() {
    const filter = byId("photo-filter").value;
    const records = Object.entries(photos).filter(([,r]) => (!filter || r.kind === filter)).sort(([,a],[,b]) => b.createdAt.localeCompare(a.createdAt));
    byId("photo-gallery").innerHTML = records.length ? records.map(([id,r]) => `<article class="photo-record"><img src="${escape(r.url)}" alt="${r.kind === "invoice" ? "Factura de servicio" : "Tablero del vehículo"}" loading="lazy"><div><strong>${r.kind === "invoice" ? "Factura de servicio" : "Foto del tablero"}</strong><p>${escape(mxDate(new Date(r.createdAt)))} · ${escape(r.state)}</p><p>${escape(r.note)}</p><div class="companion-actions"><button type="button" data-photo-share="${escape(id)}">Compartir foto</button><button type="button" data-photo-download="${escape(id)}">Descargar</button>${r.kind === "invoice" ? `<button type="button" data-photo-ai="${escape(id)}">Leer factura con IA</button>` : ""}</div></div></article>`).join("") : '<p>Aún no hay fotos en esta categoría.</p>';
    byId("backup-list").innerHTML = Object.entries(backups).sort(([,a],[,b]) => b.createdAt.localeCompare(a.createdAt)).map(([id,r]) => `<button type="button" data-backup="${escape(id)}">Descargar respaldo · ${escape(mxDate(new Date(r.createdAt)))}</button>`).join("");
  }
  async function watermark(file, state, date) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) throw new Error("Selecciona una foto JPG, PNG o WebP de hasta 20 MB. Si tu teléfono usa HEIC, exporta la foto como JPG.");
    const bitmap = await createImageBitmap(file, {imageOrientation:"from-image"});
    const ratio = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas"); canvas.width = Math.round(bitmap.width * ratio); canvas.height = Math.round(bitmap.height * ratio);
    const ctx = canvas.getContext("2d"); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
    const font = Math.max(12, Math.round(canvas.width / 48)), pad = Math.round(font * .7), height = font * 3.7;
    const lines = [mxDate(date), state + " · Fecha de registro"];
    ctx.font = `600 ${font}px sans-serif`;
    const width = Math.min(canvas.width, Math.max(...lines.map(t => ctx.measureText(t).width)) + pad * 2);
    const x = canvas.width - width, y = canvas.height - height;
    ctx.fillStyle = "rgba(15,23,58,.82)"; ctx.fillRect(x, y, width, height);
    ctx.fillStyle = "#fff"; ctx.textBaseline = "top";
    lines.forEach((t,i) => ctx.fillText(t, x + pad, y + pad + i * font * 1.45, width - pad * 2));
    return new Promise((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("No se pudo preparar la foto.")), "image/jpeg", .9));
  }
  async function upload(event) {
    event.preventDefault(); if (busy) return;
    if (!selected) return message("Primero toma o selecciona una foto.");
    busy = true; byId("photo-save").disabled = true;
    try {
      message("Preparando la marca de agua…");
      const date = new Date(), state = byId("photo-state").value;
      const blob = await watermark(selected, state, date), cfg = config();
      let signing;
      if (cfg.cloud && cfg.preset) signing = {cloud:cfg.cloud, upload_preset:cfg.preset};
      else signing = await api("sign");
      if (!/^[a-z0-9_-]+$/i.test(signing.cloud)) throw new Error("Configura tu cuenta de Cloudinary.");
      const data = new FormData(); data.append("file", blob, "foto.jpg");
      for (const [k,v] of Object.entries(signing)) if (k !== "cloud") data.append(k, v);
      message("Subiendo la foto a Cloudinary…");
      const result = await json(`https://api.cloudinary.com/v1_1/${signing.cloud}/image/upload`, {method:"POST", body:data});
      if (!/^https:\/\/res\.cloudinary\.com\//.test(result.secure_url || "")) throw new Error("Cloudinary no devolvió una imagen válida.");
      const id = crypto.randomUUID();
      const record = {kind:byId("photo-kind").value, url:result.secure_url, publicId:result.public_id, createdAt:date.toISOString(), dateKey:dateKey(date), state, note:byId("photo-note").value.trim()};
      try { await json(DB + "/photos/" + id + ".json", {method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify(record)}); }
      catch { download(new Blob([JSON.stringify({...record,id},null,2)], {type:"application/json"}), "foto-pendiente.json"); throw new Error("La foto subió a Cloudinary, pero no se pudo guardar en la bitácora. Se descargó su referencia para recuperarla; no vuelvas a subirla."); }
      photos[id] = record; selected = null; byId("photo-file").value = ""; byId("photo-gallery-file").value = ""; byId("photo-preview").hidden = true;
      renderGallery(); decorateInvoices(); countdown(); message("Foto guardada con la fecha de registro. Puedes compartirla o leer la factura.");
    } catch (error) { message(error.message); }
    finally { busy = false; byId("photo-save").disabled = false; }
  }
  function decorateInvoices() {
    document.querySelectorAll("[data-invoice-link]").forEach(node => node.remove());
    for (const [id, record] of Object.entries(photos)) {
      if (!record.serviceRecordId) continue;
      const report = [...document.querySelectorAll('[data-report="maintenance"]')].find(node => node.dataset.id === record.serviceRecordId);
      if (!report) continue;
      const button = document.createElement("button"); button.type = "button"; button.dataset.invoiceLink = id; button.textContent = "Factura";
      button.onclick = () => {byId("companion").showModal(); byId("photo-filter").value = "invoice"; renderGallery();};
      report.parentElement.prepend(button);
    }
  }
  async function imageFile(record) {
    const response = await fetch(record.url, {signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw new Error("No se pudo descargar la foto.");
    return new File([await response.blob()], `${record.kind}-${record.dateKey}.jpg`, {type:"image/jpeg"});
  }
  async function readInvoice(record) {
    byId("invoice-review").hidden = true;
    message("Leyendo la factura. Revisa la sugerencia antes de usarla…");
    const result = await api("invoice", {image:record.url});
    byId("invoice-suggestion").value = result.service || "";
    byId("invoice-review").hidden = false;
    message(result.service ? "La IA propuso este texto. Confirma que coincide con tu factura." : "No se pudo leer el servicio. Prueba con una foto más clara.");
  }
  const b64 = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer)));
  const unb64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  async function cardKey(password, salt) {
    if (password.length < 8) throw new Error("Usa una clave de al menos 8 caracteres.");
    const material = await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveKey"]);
    return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:250000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  }
  async function vault(event) {
    event.preventDefault();
    try {
      const form = event.currentTarget, salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const number = form.elements.card.value.replace(/\s/g, ""), expiry = form.elements.expiry.value;
      if (!/^\d{16}$/.test(number) || !/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) throw new Error("Revisa los 16 dígitos y el vencimiento MM/AA.");
      const key = await cardKey(form.elements.password.value, salt);
      const encrypted = await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(JSON.stringify({number,expiry})));
      localStorage.setItem("vf-card-vault",JSON.stringify({salt:b64(salt),iv:b64(iv),data:b64(encrypted)}));
      form.reset(); message("Tarjeta cifrada en este dispositivo. No se sube a la base de datos ni a los respaldos.");
    } catch (error) { message(error.message); }
  }
  async function copyCard(field) {
    const saved = JSON.parse(localStorage.getItem("vf-card-vault") || "null");
    if (!saved) throw new Error("Primero guarda la tarjeta en este dispositivo.");
    const password = byId("card-unlock").value;
    try {
      const key = await cardKey(password, unb64(saved.salt));
      const plain = await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(saved.iv)},key,unb64(saved.data));
      const value = JSON.parse(new TextDecoder().decode(plain))[field];
      await navigator.clipboard.writeText(field === "expiry" ? value.replace(/\D/g, "") : value);
      byId("card-unlock").value = ""; message("Dato copiado. Pégalo en el teclado de la llamada si tu teléfono lo permite.");
    } catch { throw new Error("No se pudo desbloquear. Revisa tu clave."); }
  }
  function calendar() {
    const p = mxParts(new Date());
    let month = Number(p.month), year = Number(p.year);
    if (Number(p.day) > 10 && ++month === 13) {month = 1; year++;}
    const day = `${year}${String(month).padStart(2,"0")}10`;
    const content = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Bitacora//Tablero//ES","BEGIN:VEVENT","UID:tablero-mensual@bitacora-vehicular","DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/,""),`DTSTART;VALUE=DATE:${day}`,"RRULE:FREQ=MONTHLY;BYMONTHDAY=10","SUMMARY:Enviar foto del tablero","DESCRIPTION:Tomar foto del kilometraje y enviarla por WhatsApp a Claudia. https://wa.me/525534000406","BEGIN:VALARM","TRIGGER:-PT9H","ACTION:DISPLAY","DESCRIPTION:Preparar foto del tablero","END:VALARM","END:VEVENT","END:VCALENDAR"].join("\r\n");
    download(new Blob([content],{type:"text/calendar;charset=utf-8"}),"recordatorio-tablero.ics");
    message("Abre el archivo en tu calendario y confirma el aviso mensual. La app muestra el pendiente cuando la abres.");
  }
  function init() {
    byId("open-companion").onclick = () => { byId("companion").showModal(); load(); };
    byId("close-companion").onclick = () => byId("companion").close();
    byId("open-invoice").onclick = () => { byId("photo-kind").value = "invoice"; byId("companion").showModal(); };
    byId("photo-form").onsubmit = upload;
    const choosePhoto = event => {
      selected = event.target.files[0] || null;
      const preview = byId("photo-preview");
      if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
      preview.hidden = !selected;
      if (selected) {preview.src = URL.createObjectURL(selected); preview.dataset.objectUrl = preview.src;}
    };
    byId("photo-file").onchange = choosePhoto;
    byId("photo-gallery-file").onchange = choosePhoto;
    byId("photo-filter").onchange = renderGallery;
    byId("refresh-photos").onclick = load;
    byId("calendar-reminder").onclick = calendar;
    byId("card-form").onsubmit = vault;
    byId("forget-card").onclick = () => {localStorage.removeItem("vf-card-vault"); message("Tarjeta eliminada de este dispositivo.");};
    const cfg = config();
    for (const key of ["cloud","preset","accessKey"]) byId("media-config").elements[key].value = cfg[key] || "";
    byId("media-config").onsubmit = event => {
      event.preventDefault(); const fields = event.currentTarget.elements;
      localStorage.setItem("vf-photo-config", JSON.stringify({cloud:fields.cloud.value.trim(),preset:fields.preset.value.trim(),accessKey:fields.accessKey.value.trim()}));
      message("Configuración guardada en este dispositivo.");
    };
    byId("invoice-use").onclick = () => {
      selectTab("maintenance");
      const fields = byId("maintenance-form").elements, suggestion = byId("invoice-suggestion").value.trim();
      if (suggestion.length > 620) return message("Reduce la sugerencia a 620 caracteres para guardarla en el servicio y la nota.");
      if ((fields.service.value || fields.note.value) && !confirm("¿Reemplazar el texto actual del servicio y su nota por la sugerencia revisada?")) return;
      fields.service.value = suggestion.slice(0,120);
      fields.note.value = suggestion.slice(120,620);
      pendingInvoice = invoiceId;
      byId("companion").close(); fields.service.focus();
    };
    byId("companion").addEventListener("click", async event => {
      const button = event.target.closest("button"); if (!button) return;
      try {
        if (button.dataset.copy) {await navigator.clipboard.writeText(button.dataset.copy); message("Copiado.");}
        if (button.dataset.card) await copyCard(button.dataset.card);
        if (button.dataset.photoAi) {await readInvoice(photos[button.dataset.photoAi]); invoiceId = button.dataset.photoAi;}
        if (button.dataset.photoDownload) { const file = await imageFile(photos[button.dataset.photoDownload]); download(file,file.name); }
        if (button.dataset.photoShare) {
          const file = await imageFile(photos[button.dataset.photoShare]);
          if (navigator.canShare?.({files:[file]})) await navigator.share({files:[file],title:"Foto del vehículo"});
          else { download(file,file.name); message("Foto descargada. Abre WhatsApp y adjúntala al mensaje."); }
        }
        if (button.dataset.backup) {
          const saved = await json(DB + "/snapshots/" + button.dataset.backup + ".json");
          if (!saved?.vehicle) throw new Error("No se encontró el respaldo completo.");
          download(new Blob([JSON.stringify({format:"visionfund-backup-v2",exportedAt:saved.createdAt,profile:Object.fromEntries(PROFILE),data:saved.vehicle},null,2)],{type:"application/json"}), "respaldo-" + button.dataset.backup + ".json");
          download(new Blob([JSON.stringify(saved,null,2)],{type:"application/json"}), "respaldo-fotos-" + button.dataset.backup + ".json");
        }
      } catch (error) { if (error.name !== "AbortError") message(error.message); }
    });
    document.addEventListener("bitacora:record-saved", async event => {
      if (event.detail.kind !== "maintenance" || !pendingInvoice) return;
      const id = pendingInvoice; pendingInvoice = null;
      try {
        await json(DB + "/photos/" + id + "/serviceRecordId.json", {method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(event.detail.id)});
        if (photos[id]) photos[id].serviceRecordId = event.detail.id;
        renderGallery(); decorateInvoices();
      } catch { toast("El servicio se guardó, pero no se pudo vincular su factura. La foto sigue en Fotos y asistencia."); }
    });
    document.addEventListener("bitacora:render", decorateInvoices);
    countdown(); load(); setInterval(countdown,60000);
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded",init) : init();
})();
