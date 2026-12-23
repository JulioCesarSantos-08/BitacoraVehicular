"use strict";


const firebaseConfig = {
  databaseURL: "https://lavanderia-nueva-default-rtdb.firebaseio.com"
};

const PROFILE = [
  ["Nombre", "Julio Cesar Santos Jimenez"],
  ["Puesto", "Regional Costa chica"],
  ["Marca", "Nissan"],
  ["Año", "2025"],
  ["Número de serie", "3N1CN8AE4SK608653"],
  ["Número económico", "01ET000132"],
  ["Placas", "HBJ151J"]
];


const SHARED_PATH = "visionfundPersonal";
const LEGACY_PATH = "visionfundBitacora";
const emptyData = () => ({
  schemaVersion: 2,
  migrationDone: false,
  fuel: {},
  maintenance: {},
  settings: {}
});

const app = {
  data: emptyData(),
  busy: false,
  syncing: false,
  sequence: 0,
  editing: {},
  drafts: {},
  report: null,
  loaded: false,
  etag: null
};

function newId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;

  const hex = Array.from(
    bytes,
    n => n.toString(16).padStart(2, "0")
  ).join("");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20)
  ].join("-");
}

const $ = id => document.getElementById(id);

const money = cents =>
  new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN"
  }).format(cents / 100);

const number = (value, digits = 0) =>
  new Intl.NumberFormat("es-MX", {
    maximumFractionDigits: digits
  }).format(value);

const escapeHTML = value =>
  String(value).replace(
    /[&<>"']/g,
    c =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      })[c]
  );

const localDate = (date = new Date()) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-") +
  "T" +
  [date.getHours(), date.getMinutes()]
    .map(v => String(v).padStart(2, "0"))
    .join(":");

const dateText = value =>
  new Intl.DateTimeFormat("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(new Date(value));

const timeText = value =>
  new Intl.DateTimeFormat("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).format(new Date(value));

const sorted = records =>
  Object.entries(records)
    .map(([id, r]) => ({ ...r, id }))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.odometer - b.odometer ||
        a.id.localeCompare(b.id)
    );

const fingerprint = record =>
  record
    ? JSON.stringify(
        Object.keys(record)
          .sort()
          .map(key => [key, record[key]])
      )
    : "";

function scaled(value, precision, label, optional = false) {
  const text = String(value).trim();

  if (!text && optional) return 0;

  if (
    !new RegExp("^\\d+(?:\\.\\d{1," + precision + "})?$").test(text)
  ) {
    throw new Error(
      "Revisa " +
        label +
        ". Usa como máximo " +
        precision +
        " decimales."
    );
  }

  const [whole, fraction = ""] = text.split(".");

  const result =
    Number(whole) * 10 ** precision +
    Number(fraction.padEnd(precision, "0"));

  if (!Number.isSafeInteger(result)) {
    throw new Error("El valor de " + label + " es demasiado grande.");
  }

  return result;
}


function validateState(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    input.schemaVersion !== 2 ||
    Object.keys(input).some(
      k => !["schemaVersion", "migrationDone", "fuel", "maintenance", "settings"].includes(k)
    )
  ) {
    throw new Error("El formato de la bitácora no es compatible.");
  }

  if (
    input.migrationDone !== undefined &&
    typeof input.migrationDone !== "boolean"
  ) {
    throw new Error("El estado de recuperación no es válido.");
  }

  const result = {
    schemaVersion: 2,
    migrationDone: input.migrationDone === true,
    fuel: {},
    maintenance: {},
    settings: {}
  };

  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

  for (const kind of ["fuel", "maintenance"]) {
    const records = input[kind] || {};

    if (typeof records !== "object" || Array.isArray(records)) {
      throw new Error("El historial no tiene un formato válido.");
    }

    for (const [id, r] of Object.entries(records)) {
      const fields = [
        "date",
        "odometer",
        "costCents",
        "note",
        "createdAt",
        "updatedAt",
        "fundCycleId",
        ...(kind === "fuel" ? ["litersMl", "fullTank"] : ["service"])
      ];

      if (
        !uuid.test(id) ||
        !r ||
        typeof r !== "object" ||
        Object.keys(r).some(k => !fields.includes(k)) ||
        fields.some(k => !(k in r))
      ) {
        throw new Error("Hay un registro con formato inválido.");
      }

      if (
        typeof r.date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(r.date) ||
        !Number.isFinite(new Date(r.date).getTime()) ||
        localDate(new Date(r.date)) !== r.date
      ) {
        throw new Error("Revisa la fecha y hora del registro.");
      }

      if (
        !Number.isSafeInteger(r.odometer) ||
        r.odometer < 0 ||
        r.odometer > 9999999
      ) {
        throw new Error("El kilometraje debe ser un entero entre 0 y 9,999,999.");
      }

      if (
        !Number.isSafeInteger(r.costCents) ||
        r.costCents < (kind === "fuel" ? 1 : 0) ||
        r.costCents > 1000000000
      ) {
        throw new Error("Revisa el importe del registro.");
      }

      if (
        typeof r.note !== "string" ||
        r.note.length > 500 ||
        !Number.isSafeInteger(r.createdAt) ||
        !Number.isSafeInteger(r.updatedAt) ||
        r.createdAt < 1 ||
        r.updatedAt < r.createdAt
      ) {
        throw new Error("La nota o las fechas internas del registro no son válidas.");
      }

      if (
        typeof r.fundCycleId !== "string" ||
        r.fundCycleId !== "" && !uuid.test(r.fundCycleId)
      ) {
        throw new Error("El identificador del saldo no es válido.");
      }

      if (
        kind === "fuel" &&
        (
          !Number.isSafeInteger(r.litersMl) ||
          r.litersMl < 1 ||
          r.litersMl > 10000000 ||
          typeof r.fullTank !== "boolean"
        )
      ) {
        throw new Error("Revisa los litros y el indicador de tanque lleno.");
      }

      if (
        kind === "maintenance" &&
        (
          typeof r.service !== "string" ||
          !r.service.trim() ||
          r.service.length > 120
        )
      ) {
        throw new Error("Escribe el servicio realizado, con máximo 120 caracteres.");
      }

      result[kind][id] = { ...r };
    }
  }

  const settings = input.settings || {};

  if (
    typeof settings !== "object" ||
    Array.isArray(settings) ||
    Object.keys(settings).some(k => !["nextServiceKm", "fund"].includes(k))
  ) {
    throw new Error("La configuración no es válida.");
  }

  if (
    settings.nextServiceKm !== undefined &&
    settings.nextServiceKm !== null
  ) {
    if (
      !Number.isSafeInteger(settings.nextServiceKm) ||
      settings.nextServiceKm < 0 ||
      settings.nextServiceKm > 9999999
    ) {
      throw new Error("Revisa el kilometraje del próximo servicio.");
    }

    result.settings.nextServiceKm = settings.nextServiceKm;
  }

  if (settings.fund) {
    const fund = settings.fund;

    if (
      typeof fund !== "object" ||
      Object.keys(fund).length !== 3 ||
      !Number.isSafeInteger(fund.amountCents) ||
      fund.amountCents < 0 ||
      fund.amountCents > 1000000000 ||
      !uuid.test(fund.cycleId) ||
      !Number.isSafeInteger(fund.updatedAt) ||
      fund.updatedAt < 1
    ) {
      throw new Error("Revisa el saldo disponible de la tarjeta.");
    }

    result.settings.fund = {
      amountCents: fund.amountCents,
      cycleId: fund.cycleId,
      updatedAt: fund.updatedAt
    };
  }

  return result;
}

function chronological(data) {
  return ["fuel", "maintenance"]
    .flatMap(kind =>
      Object.entries(data[kind]).map(([id, r]) => ({
        ...r,
        kind,
        id
      }))
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.odometer - b.odometer ||
        (a.kind + a.id).localeCompare(b.kind + b.id)
    );
}

function validatePlacement(data, kind, id) {
  const records = chronological(data);
  const at = records.findIndex(r => r.kind === kind && r.id === id);
  const r = records[at];

  if (!r) throw new Error("No se encontró el registro.");

  const previous = records[at - 1];
  const next = records[at + 1];

  if (previous && r.odometer < previous.odometer) {
    throw new Error(
      "El kilometraje debe ser al menos " +
      number(previous.odometer) +
      " km, según el registro anterior del " +
      dateText(previous.date) +
      "."
    );
  }

  if (next && r.odometer > next.odometer) {
    throw new Error(
      "El kilometraje supera los " +
      number(next.odometer) +
      " km del siguiente registro, fechado el " +
      dateText(next.date) +
      ". Revisa la fecha o el kilometraje."
    );
  }

  if (
    kind === "fuel" &&
    Object.entries(data.fuel).some(
      ([otherId, other]) =>
        otherId !== id &&
        other.date === r.date &&
        other.odometer === r.odometer
    )
  ) {
    throw new Error("Ya existe una carga con esa fecha, hora y kilometraje.");
  }
}

function chronologyIssues(data) {
  const records = chronological(data);

  return records.filter(
    (r, i) => i > 0 && r.odometer < records[i - 1].odometer
  ).length;
}


function derive(data) {
  let previous = null;
  let baseline = null;
  let liters = 0;
  let validWindow = true;

  return sorted(data.fuel).map(r => {
    const invalid = Boolean(previous && r.odometer < previous.odometer);

    if (invalid) validWindow = false;

    const item = {
      ...r,
      previousOdometer: previous ? previous.odometer : null,
      distance: previous && !invalid
        ? r.odometer - previous.odometer
        : null,
      distanceInvalid: invalid,
      efficiency: null,
      efficiencyDistance: null,
      efficiencyLiters: null,
      baselineDate: null
    };

    if (baseline) liters += r.litersMl;

    if (r.fullTank) {
      if (baseline && liters > 0 && validWindow) {
        Object.assign(item, {
          efficiency:
            (r.odometer - baseline.odometer) / (liters / 1000),
          efficiencyDistance: r.odometer - baseline.odometer,
          efficiencyLiters: liters / 1000,
          baselineDate: baseline.date
        });
      }

      baseline = r;
      liters = 0;
      validWindow = true;
    }

    previous = r;

    return item;
  });
}

function status(text, kind = "") {
  if (typeof document === "undefined") return;

  $("status").textContent = text;
  $("status").className = "status " + kind;
}

function toast(text) {
  if (typeof document === "undefined") return;

  $("toast").textContent = text;
  $("toast").hidden = false;

  clearTimeout(toast.timer);

  toast.timer = setTimeout(() => {
    $("toast").hidden = true;
  }, 5000);
}

async function request(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      cache: "no-store",
      referrerPolicy: "no-referrer"
    });

    const body = await response.json();

    return { response, body };
  } catch {
    throw new Error(
      "No se pudo confirmar la operación. Revisa tu conexión y pulsa Actualizar antes de repetirla."
    );
  } finally {
    clearTimeout(timer);
  }
}


function upgradeLegacy(data) {
  if (!data || data.schemaVersion !== 1) {
    throw new Error(
      "Hay una bitácora anterior con formato desconocido. Los datos originales se conservaron."
    );
  }

  const candidate = emptyData();

  for (const kind of ["fuel", "maintenance"]) {
    if (
      data[kind] &&
      (typeof data[kind] !== "object" || Array.isArray(data[kind]))
    ) {
      throw new Error(
        "El historial anterior requiere revisión. Los datos originales se conservaron."
      );
    }

    for (const [id, r] of Object.entries(data[kind] || {})) {
      candidate[kind][id] = {
        ...r,
        fundCycleId: ""
      };
    }
  }

  return validateState(candidate);
}

function mergeLegacy(current, legacy) {
  const combined = validateState(current);
  const imported = { fuel: {}, maintenance: {} };

  if (legacy !== null) {
    if (typeof legacy !== "object" || Array.isArray(legacy)) {
      throw new Error(
        "No se pudo reconocer el historial anterior. Los datos originales se conservaron."
      );
    }

    const sources = legacy.schemaVersion === 1
      ? [legacy]
      : Object.values(legacy);

    for (const source of sources) {
      const upgraded = upgradeLegacy(source);

      for (const kind of ["fuel", "maintenance"]) {
        for (const [id, r] of Object.entries(upgraded[kind])) {
          if (
            !imported[kind][id] ||
            r.updatedAt > imported[kind][id].updatedAt
          ) {
            imported[kind][id] = r;
          }
        }
      }
    }

    for (const kind of ["fuel", "maintenance"]) {
      for (const [id, r] of Object.entries(imported[kind])) {
        if (!combined[kind][id]) combined[kind][id] = r;
      }
    }
  }

  combined.migrationDone = true;

  return validateState(combined);
}

function fundBalance(data) {
  const fund = data.settings.fund;

  if (!fund) return null;

  const spent = ["fuel", "maintenance"].reduce(
    (sum, kind) =>
      sum +
      Object.values(data[kind])
        .filter(r => r.fundCycleId === fund.cycleId)
        .reduce((total, r) => total + r.costCents, 0),
    0
  );

  return fund.amountCents - spent;
}

function setFund(
  data,
  amountCents,
  cycleId = newId(),
  updatedAt = Date.now()
) {
  data.settings.fund = {
    amountCents,
    cycleId,
    updatedAt
  };
}

function placeRecord(data, kind, id, record, editing) {
  if (
    editing &&
    fingerprint(data[kind][id]) !== editing.original
  ) {
    throw new Error(
      "El registro cambió en otro dispositivo. Actualiza y vuelve a editarlo."
    );
  }

  if (!editing && data[kind][id]) {
    throw new Error(
      "Ese registro ya se guardó. Revisa el historial antes de repetirlo."
    );
  }

  data[kind][id] = {
    ...record,
    fundCycleId: editing
      ? data[kind][id].fundCycleId
      : data.settings.fund?.cycleId || ""
  };

  validateState(data);
  validatePlacement(data, kind, id);
}

async function readSharedSnapshot() {
  const url =
    firebaseConfig.databaseURL +
    "/" +
    SHARED_PATH +
    ".json";

  const { response, body } = await request(url, {
    headers: {
      "X-Firebase-ETag": "true"
    }
  });

  if (!response.ok) {
    throw new Error(
      "No se pudo consultar la bitácora compartida. Publica las reglas actualizadas de Realtime Database y pulsa Actualizar."
    );
  }

  const etag = response.headers.get("etag");

  if (!etag) {
    throw new Error(
      "No se recibió la versión de los datos. No se guardaron cambios."
    );
  }

  return {
    data: body === null ? emptyData() : validateState(body),
    etag,
    url
  };
}

async function writeSnapshot(snapshot, data) {
  return request(snapshot.url, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "If-Match": snapshot.etag
    },
    body: JSON.stringify(data)
  });
}

async function readDatabase() {
  for (let attempt = 0; attempt < 4; attempt++) {
    const snapshot = await readSharedSnapshot();

    if (snapshot.data.migrationDone) return snapshot;

    const previous = await request(
      firebaseConfig.databaseURL +
      "/" +
      LEGACY_PATH +
      ".json"
    );

    if (!previous.response.ok) {
      throw new Error(
        "No se pudieron recuperar los registros anteriores. Publica las reglas actualizadas y pulsa Actualizar. El historial original se conserva."
      );
    }

    const migrated = mergeLegacy(snapshot.data, previous.body);
    const { response } = await writeSnapshot(snapshot, migrated);

    if (response.status === 412) continue;

    if (!response.ok) {
      throw new Error(
        "No se pudo guardar la recuperación del historial. Los datos originales se conservan."
      );
    }

    return readSharedSnapshot();
  }

  throw new Error(
    "La bitácora cambió durante la recuperación. Pulsa Actualizar."
  );
}

function setBusy(value) {
  app.busy = value;

  if (typeof document !== "undefined") {
    document
      .querySelectorAll("button:not(#close-report)")
      .forEach(b => {
        b.disabled = value;
      });
  }
}


async function mutate(change) {
  if (app.busy) {
    throw new Error("Espera a que termine la operación anterior.");
  }

  setBusy(true);
  app.sequence++;

  status("Guardando en la bitácora compartida…", "pending");

  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const snapshot = await readDatabase();

      app.data = snapshot.data;
      app.loaded = true;

      const candidate = structuredClone(snapshot.data);

      change(candidate);

      const validated = validateState(candidate);
      const { response } = await writeSnapshot(snapshot, validated);

      if (response.status === 412) continue;

      if (!response.ok) {
        throw new Error(
          "No se guardaron cambios. Revisa las reglas de la base de datos y la conexión."
        );
      }

      app.data = validated;
      app.etag = null;

      status(
        "Guardado. La misma información está disponible en todos tus dispositivos."
      );

      return;
    }

    throw new Error(
      "La bitácora está cambiando desde otro dispositivo. Actualiza e inténtalo nuevamente."
    );
  } catch (error) {
    status(error.message, "error");
    throw error;
  } finally {
    setBusy(false);
    render();
  }
}

async function sync(silent = false) {
  if (app.busy || app.syncing) return;

  app.syncing = true;

  const sequence = ++app.sequence;

  if (!silent || !app.loaded) {
    status("Consultando la bitácora compartida…", "pending");
  }

  try {
    const snapshot = await readDatabase();

    if (sequence !== app.sequence || app.busy) return;

    if (!app.loaded || snapshot.etag !== app.etag) {
      app.data = snapshot.data;
      app.loaded = true;
      app.etag = snapshot.etag;
      render();
    }

    status(
      "Bitácora compartida sincronizada · " + timeText(localDate())
    );
  } catch (error) {
    if (sequence === app.sequence) status(error.message, "error");
  } finally {
    app.syncing = false;
  }
}

function filtered(records) {
  const month = $("month").value;

  return records.filter(r => !month || r.date.startsWith(month));
}


function showDataWarning(issues) {
  const warning = document.getElementById("data-warning");
  if (!warning) return;
  const messages = [];
  if (app.realtimePending && !app.data.migrationDone) messages.push("Los registros anteriores de Realtime Database no se pudieron recuperar automáticamente. En Mi vehículo → Importar respaldo puedes cargar un respaldo de la app o un JSON exportado de esa base. Los registros originales se conservan y los nuevos se guardan en Firestore.");
  if (issues) messages.push("Se conservaron registros con kilometrajes que no siguen el orden de fechas. Revisa esos registros; los intervalos inconsistentes no se usan para calcular rendimiento.");
  warning.hidden = messages.length === 0;
  warning.textContent = messages.join(" ");
}

function render() {
  if (typeof document === "undefined") return;
  const fuels = derive(app.data), maintenance = sorted(app.data.maintenance), visibleMaintenance = filtered(maintenance);
  $("fuel-total").textContent = money(fuels.reduce((n, r) => n + r.costCents, 0));
  $("fuel-count").textContent = fuels.length + (fuels.length === 1 ? " carga registrada" : " cargas registradas");
  $("liters-total").textContent = number(fuels.reduce((n, r) => n + r.litersMl, 0) / 1000, 3) + " L";
  const distances = fuels.filter(r => r.distance !== null);
  $("distance-total").textContent = distances.length ? number(distances.reduce((n, r) => n + r.distance, 0)) + " km entre cargas registradas" : "Sin recorridos calculados";
  $("maintenance-summary").textContent = visibleMaintenance.length + (visibleMaintenance.length === 1 ? " servicio · " : " servicios · ") + money(visibleMaintenance.reduce((n, r) => n + r.costCents, 0));
  const balance = fundBalance(app.data), next = app.data.settings.nextServiceKm;
  $("fund-balance").textContent = !app.loaded ? "Cargando…" : balance === null ? "Sin establecer" : money(balance);
  $("fund-balance").classList.toggle("negative", balance !== null && balance < 0);
  $("service-km").textContent = !app.loaded ? "Cargando…" : next === undefined ? "Sin establecer" : number(next) + " km";
  $("period-label").textContent = $("month").value ? "Registros del mes seleccionado" : "Todos los registros";
  const issues = chronologyIssues(app.data);
  showDataWarning(issues);
  for (const [kind, records] of [["fuel", filtered(fuels)], ["maintenance", visibleMaintenance]]) $(kind + "-history").innerHTML = records.length ? [...records].reverse().map(r => recordHTML(kind, r)).join("") : '<div class="empty"><strong>Aún no hay registros en este periodo.</strong>Agrega el primero o pulsa Ver todo.</div>';
  updateEstimate();
  document.dispatchEvent(new CustomEvent("bitacora:render"));
}


function recordHTML(kind, r) {
  const fuel = kind === "fuel";

  const metric = (label, value, extra = "") =>
    '<div class="record-chip ' + extra + '"><span>' +
    label + '</span><b>' + escapeHTML(value) + '</b></div>';

  const icon = name => name === "edit"
    ? '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true" focusable="false"><path d="m15 5 4 4M4 20l4-1 12-12a2.8 2.8 0 0 0-4-4L4 15l-1 6Z"/></svg>'
    : '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true" focusable="false"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>';

  const badge = fuel
    ? r.fullTank
      ? '<span class="record-badge full-tank">Tanque lleno</span>'
      : '<span class="record-badge partial-tank">Carga parcial</span>'
    : '<span class="record-badge service-badge">Servicio</span>';

  const distance = r.distanceInvalid
    ? "Revisar km"
    : r.distance === null
      ? "Inicio"
      : number(r.distance) + " km";

  const efficiency = r.efficiency === null
    ? "Pendiente"
    : number(r.efficiency, 2) + " km/L";

  return (
    '<article class="record ' +
    (fuel ? 'record-fuel' : 'record-maintenance') +
    '"><div class="record-top"><div class="record-date"><b>' +
    escapeHTML(dateText(r.date)) +
    '</b><span>' +
    escapeHTML(timeText(r.date)) +
    '</span></div><strong class="record-amount">' +
    money(r.costCents) +
    '</strong></div>' +
    (!fuel
      ? '<p class="record-service">' + escapeHTML(r.service) + '</p>'
      : '') +
    '<div class="record-metrics">' +
    metric("Odómetro", number(r.odometer) + " km") +
    (fuel
      ? metric("Litros", number(r.litersMl / 1000, 3) + " L") +
        metric("Recorrido", distance, r.distanceInvalid ? "chip-warning" : "") +
        metric("Rinde", efficiency)
      : '') +
    '</div>' +
    (r.note
      ? '<details class="record-note-details"><summary>Ver nota</summary><p class="record-note">' +
        escapeHTML(r.note) +
        '</p></details>'
      : '') +
    '<div class="record-footer">' +
    badge +
    '<div class="record-actions"><button type="button" class="record-report" data-report="' +
    kind +
    '" data-id="' +
    r.id +
    '">Ver reporte</button><button type="button" class="record-icon" data-edit="' +
    kind +
    '" data-id="' +
    r.id +
    '" aria-label="Editar registro" title="Editar">' +
    icon("edit") +
    '</button><button type="button" class="record-icon record-delete" data-delete="' +
    kind +
    '" data-id="' +
    r.id +
    '" aria-label="Eliminar registro" title="Eliminar">' +
    icon("delete") +
    '</button></div></div></article>'
  );
}

function selectHistory(kind) {
  if (!["fuel", "maintenance"].includes(kind)) return;
  document.querySelectorAll("[data-history]").forEach(button => {
    const selected = button.dataset.history === kind;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  for (const name of ["fuel", "maintenance"]) $("history-" + name + "-panel").hidden = name !== kind;
}

function selectTab(kind, moveFocus = true) {
  if (!["fuel", "maintenance", "history", "vehicle"].includes(kind)) return;
  document.querySelectorAll("[data-tab]").forEach(button => {
    const selected = button.dataset.tab === kind;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  for (const name of ["fuel", "maintenance", "history", "vehicle"]) $("panel-" + name).hidden = name !== kind;
  const titles = { fuel: "Registrar gasolina", maintenance: "Registrar servicio", history: "Historial de registros", vehicle: "Mi vehículo" };
  $("page-title").textContent = titles[kind];
  if (moveFocus) {
    const heading = $("panel-" + kind).querySelector("h2");
    if (heading) { heading.setAttribute("tabindex", "-1"); heading.focus({ preventScroll: true }); }
    window.scrollTo({ top: 0, behavior: "auto" });
  }
}

function resetForm(kind) {
  const form = $(kind + "-form");

  form.reset();
  form.elements.date.value = localDate();

  delete app.editing[kind];

  app.drafts[kind] = newId();

  $(kind + "-title").textContent =
    kind === "fuel"
      ? "Registrar carga"
      : "Registrar mantenimiento";

  $(kind + "-error").textContent = "";

  form.querySelector("[data-cancel]").hidden = true;

  form.querySelector("[type=submit]").textContent =
    kind === "fuel"
      ? "Guardar carga"
      : "Guardar mantenimiento";

  updateEstimate();
}

function updateEstimate() {
  if (typeof document === "undefined") return;

  const form = $("fuel-form");
  const date = form.elements.date.value;
  const odometer = form.elements.odometer.value;

  const previous = sorted(app.data.fuel)
    .filter(
      r =>
        r.id !== app.editing.fuel?.id &&
        (
          r.date < date ||
          (
            r.date === date &&
            odometer !== "" &&
            r.odometer <= Number(odometer)
          )
        )
    )
    .at(-1);

  $("fuel-estimate").textContent = !previous
    ? "Esta carga será el punto de partida si no hay una carga anterior."
    : odometer === ""
      ? "Carga anterior: " +
        number(previous.odometer) +
        " km · " +
        dateText(previous.date)
      : Number(odometer) < previous.odometer
        ? "Revisa el kilometraje: es menor al de la carga anterior."
        : "Recorrido desde la carga anterior: " +
          number(Number(odometer) - previous.odometer) +
          " km.";
}


async function submitRecord(kind, event) {
  event.preventDefault();

  if (app.busy) return;

  const fields = $(kind + "-form").elements;

  $(kind + "-error").textContent = "";

  try {
    const editing = app.editing[kind];
    const now = Date.now();
    const id = editing?.id || app.drafts[kind];

    const r = {
      date: fields.date.value,
      odometer: Number(fields.odometer.value),
      costCents: scaled(
        fields.cost.value,
        2,
        "el importe",
        kind === "maintenance"
      ),
      note: fields.note.value.trim(),
      createdAt: editing ? editing.snapshot.createdAt : now,
      updatedAt: editing
        ? Math.max(now, editing.snapshot.updatedAt)
        : now
    };

    if (kind === "fuel") {
      Object.assign(r, {
        litersMl: scaled(fields.liters.value, 3, "los litros"),
        fullTank: fields.fullTank.checked
      });
    } else {
      r.service = fields.service.value.trim();
    }

    await mutate(data =>
      placeRecord(data, kind, id, r, editing)
    );

    if (
      $("month").value &&
      !r.date.startsWith($("month").value)
    ) {
      $("month").value = "";
    }

    resetForm(kind);
    render();
    document.dispatchEvent(new CustomEvent("bitacora:record-saved", {detail:{kind,id}}));

    toast("Registro guardado. El saldo disponible se actualizó.");
  } catch (error) {
    $(kind + "-error").textContent = error.message;
  }
}

function editRecord(kind, id) {
  const r = app.data[kind][id];

  if (!r) return;

  selectTab(kind);

  const form = $(kind + "-form");
  const fields = form.elements;

  app.editing[kind] = {
    id,
    original: fingerprint(r),
    snapshot: { ...r }
  };

  fields.date.value = r.date;
  fields.odometer.value = r.odometer;
  fields.cost.value = (r.costCents / 100).toFixed(2);
  fields.note.value = r.note;

  if (kind === "fuel") {
    fields.liters.value = r.litersMl / 1000;
    fields.fullTank.checked = r.fullTank;
  } else {
    fields.service.value = r.service;
  }

  $(kind + "-title").textContent =
    kind === "fuel"
      ? "Editar carga"
      : "Editar mantenimiento";

  $(kind + "-error").textContent = "";

  form.querySelector("[data-cancel]").hidden = false;
  form.querySelector("[type=submit]").textContent = "Guardar cambios";

  form.scrollIntoView({
    behavior: "smooth",
    block: "center"
  });

  updateEstimate();
}

async function deleteRecord(kind, id) {
  const r = app.data[kind][id];

  if (
    !r ||
    !confirm(
      "¿Eliminar este registro del " +
        dateText(r.date) +
        "? Los recorridos y rendimientos se recalcularán."
    )
  ) {
    return;
  }

  const original = fingerprint(r);

  try {
    await mutate(data => {
      if (fingerprint(data[kind][id]) !== original) {
        throw new Error(
          "El registro cambió en otro dispositivo. Actualiza antes de eliminarlo."
        );
      }

      delete data[kind][id];
    });

    if (app.editing[kind]?.id === id) resetForm(kind);

    toast("Registro eliminado.");
  } catch (error) {
    toast(error.message);
  }
}


async function makeReport(kind, id) {
  const fuel = kind === "fuel";
  const r = fuel
    ? derive(app.data).find(item => item.id === id)
    : app.data.maintenance[id];

  if (!r) return;

  try {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 1;

    const c = canvas.getContext("2d");
    const W = 960;
    const M = 28;
    const area = W - M * 2;

    const color = {
      navy: "#172149",
      pink: "#c80050",
      text: "#1d2b4c",
      muted: "#596780",
      blue: "#e6edfc",
      mint: "#e2f2ec",
      lilac: "#eee8fa",
      rose: "#fce8f1"
    };

    const font = (size, bold = false) => {
      c.font = (bold ? "700 " : "400 ") + size + "px Arial, sans-serif";
    };

    const lines = (value, width, size, bold = false) => {
      font(size, bold);

      const result = [];
      const paragraphs = String(value)
        .trim()
        .replace(/\r/g, "")
        .replace(/\n[ \t]*\n+/g, "\n\n")
        .split("\n");

      for (const paragraph of paragraphs) {
        let row = "";

        for (const word of paragraph.split(/\s+/).filter(Boolean)) {
          const candidate = row ? row + " " + word : word;

          if (c.measureText(candidate).width <= width) {
            row = candidate;
            continue;
          }

          if (row) {
            result.push(row);
            row = "";
          }

          if (c.measureText(word).width <= width) {
            row = word;
          } else {
            for (const char of word) {
              if (row && c.measureText(row + char).width > width) {
                result.push(row);
                row = "";
              }

              row += char;
            }
          }
        }

        result.push(row);
      }

      return result;
    };

    const profile = Object.fromEntries(PROFILE);

    const nameLines = lines(profile.Nombre || "", 610, 26, true);
    const roleLines = profile.Puesto
      ? lines(profile.Puesto, 610, 20)
      : [];

    const nameY = 254;
    const roleY = nameY + nameLines.length * 31 + 1;
    const personBottom = Math.max(324, roleY + roleLines.length * 25);
    const serialY = personBottom + 22;
    const metricY = serialY + 62;

    const serviceLines = fuel
      ? []
      : lines(r.service, area - 32, 26, true);

    const serviceHeight = 50 + serviceLines.length * 31;

    const metricsBottom = fuel
      ? metricY + 176
      : metricY + serviceHeight + 12 + 64;

    const reference = fuel
      ? (
          r.previousOdometer === null
            ? "Primer registro"
            : "Odómetro anterior: " + number(r.previousOdometer) + " km"
        ) +
        " · " +
        (r.fullTank ? "Tanque lleno" : "Carga parcial") +
        " · " +
        money(Math.round(r.costCents / (r.litersMl / 1000))) +
        "/L"
      : "";

    const efficiencyNote = fuel
      ? r.efficiency === null
        ? "Rendimiento pendiente de llenados completos válidos."
        : dateText(r.baselineDate) +
          " al " +
          dateText(r.date) +
          ": " +
          number(r.efficiencyDistance) +
          " km / " +
          number(r.efficiencyLiters, 3) +
          " L."
      : "";

    const infoLines = fuel
      ? [
          ...lines(reference, area, 18),
          ...lines(efficiencyNote, area, 18)
        ]
      : [];

    const infoY = metricsBottom + 28;
    const note = String(r.note || "").trim();
    const noteLines = note ? lines(note, area - 32, 20) : [];

    const noteTop = infoLines.length
      ? infoY + infoLines.length * 23 + 3
      : metricsBottom + 16;

    const noteHeight = noteLines.length
      ? 53 + noteLines.length * 25
      : 0;

    const footerY = noteTop + noteHeight + 15;

    canvas.height = Math.ceil(footerY + 48);

    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, W, canvas.height);

    const box = (x, y, w, h, fill, radius = 10) => {
      c.fillStyle = fill;
      c.beginPath();
      c.moveTo(x + radius, y);
      c.lineTo(x + w - radius, y);
      c.quadraticCurveTo(x + w, y, x + w, y + radius);
      c.lineTo(x + w, y + h - radius);
      c.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
      c.lineTo(x + radius, y + h);
      c.quadraticCurveTo(x, y + h, x, y + h - radius);
      c.lineTo(x, y + radius);
      c.quadraticCurveTo(x, y, x + radius, y);
      c.closePath();
      c.fill();
    };

    const text = (
      value,
      x,
      y,
      size = 24,
      fill = color.text,
      bold = false,
      maxWidth = area
    ) => {
      value = String(value);
      font(size, bold);

      while (c.measureText(value).width > maxWidth && size > 14) {
        size--;
        font(size, bold);
      }

      c.fillStyle = fill;
      c.fillText(value, x, y);
    };

    const printLines = (
      items,
      x,
      y,
      step,
      size,
      fill,
      bold = false
    ) => {
      items.forEach((value, i) => {
        text(value, x, y + i * step, size, fill, bold);
      });
    };

    c.fillStyle = color.navy;
    c.fillRect(0, 0, W, 116);

    c.fillStyle = color.pink;
    c.fillRect(0, 112, W, 4);

    box(22, 18, 238, 80, "#ffffff", 9);

    const logo = await new Promise(resolve => {
      const image = new Image();

      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = "imagenes/logo.png";

      if (image.complete && image.naturalWidth) resolve(image);
    });

    if (logo) {
      const imageW = logo.naturalWidth || logo.width;
      const imageH = logo.naturalHeight || logo.height;
      const height = 216 * imageH / imageW;

      c.drawImage(
        logo,
        33,
        18 + (80 - height) / 2,
        216,
        height
      );
    } else {
      text("VisionFund", 36, 72, 35, color.navy, true, 212);
    }

    const folio =
      "VF-" +
      r.date.slice(0, 10).replaceAll("-", "") +
      "-" +
      id.slice(0, 8).toUpperCase();

    text("REPORTE DE RECORRIDO", 286, 39, 16, "#cbd4ed", true);

    text(
      fuel ? "Carga de combustible" : "Mantenimiento",
      286,
      75,
      31,
      "#ffffff",
      true,
      640
    );

    text(folio, 286, 100, 17, "#dce3f5");

    c.fillStyle = color.blue;
    c.fillRect(0, 116, W, 86);

    c.fillStyle = color.pink;
    c.fillRect(680, 116, 280, 86);

    text("FECHA Y HORA", M, 144, 16, color.muted, true);

    text(
      dateText(r.date) + " · " + timeText(r.date),
      M,
      180,
      25,
      color.text,
      true,
      620
    );

    text("TOTAL MXN", 700, 143, 16, "#ffe6f0", true);
    text(money(r.costCents), 700, 183, 34, "#ffffff", true, 232);

    text("CONDUCTOR", M, 228, 16, color.muted, true);
    printLines(nameLines, M, nameY, 31, 26, color.text, true);
    printLines(roleLines, M, roleY, 25, 20, color.muted);

    box(680, 218, 252, 106, color.blue, 9);

    text(
      (profile.Marca || "") + " · " + (profile["Año"] || ""),
      696,
      244,
      21,
      color.text,
      true,
      220
    );

    text("PLACAS", 696, 269, 15, color.muted, true);
    text(profile.Placas || "", 696, 306, 31, color.navy, true, 220);

    text("NO. DE SERIE", M, serialY, 16, color.muted, true);

    text(
      profile["Número de serie"] || "",
      M,
      serialY + 29,
      24,
      color.text,
      true,
      490
    );

    text("NO. ECONÓMICO", 560, serialY, 16, color.muted, true);

    text(
      profile["Número económico"] || "",
      560,
      serialY + 29,
      24,
      color.text,
      true,
      372
    );

    if (fuel) {
      const metrics = [
        [
          "KILOMETRAJE ACTUAL",
          number(r.odometer) + " km",
          color.blue
        ],
        [
          "LITROS CARGADOS",
          number(r.litersMl / 1000, 3) + " L",
          color.mint
        ],
        [
          "RECORRIDO",
          r.distanceInvalid
            ? "Revisar km"
            : r.distance === null
              ? "Sin referencia"
              : number(r.distance) + " km",
          color.lilac
        ],
        [
          "RENDIMIENTO",
          r.efficiency === null
            ? "Pendiente"
            : number(r.efficiency, 2) + " km/L",
          color.rose
        ]
      ];

      metrics.forEach(([label, value, fill], i) => {
        const x = M + i % 2 * 458;
        const y = metricY + Math.floor(i / 2) * 94;

        box(x, y, 446, 82, fill, 9);
        text(label, x + 16, y + 25, 16, color.muted, true);
        text(value, x + 16, y + 63, 31, color.text, true, 414);
      });

      printLines(infoLines, M, infoY, 23, 18, color.muted);
    } else {
      box(M, metricY, area, serviceHeight, color.rose, 9);

      text(
        "SERVICIO REALIZADO",
        M + 16,
        metricY + 25,
        16,
        "#92325c",
        true
      );

      printLines(
        serviceLines,
        M + 16,
        metricY + 60,
        31,
        26,
        color.text,
        true
      );

      const y = metricY + serviceHeight + 12;

      box(M, y, area, 64, color.blue, 9);

      text(
        "KILOMETRAJE DEL SERVICIO",
        M + 16,
        y + 38,
        17,
        color.muted,
        true,
        490
      );

      const value = number(r.odometer) + " km";

      font(30, true);

      text(
        value,
        W - M - 16 - c.measureText(value).width,
        y + 42,
        30,
        color.navy,
        true,
        300
      );
    }

    if (noteLines.length) {
      box(M, noteTop, area, noteHeight, "#f0f3fa", 9);

      text(
        "OBSERVACIONES",
        M + 16,
        noteTop + 24,
        15,
        color.muted,
        true
      );

      printLines(
        noteLines,
        M + 16,
        noteTop + 52,
        25,
        20,
        color.text
      );
    }

    c.fillStyle = "#d9e0ee";
    c.fillRect(M, footerY, area, 1);

    text(
      "VisionFund · Control vehicular",
      M,
      footerY + 27,
      17,
      color.muted
    );

    c.fillStyle = color.pink;
    c.fillRect(0, canvas.height - 6, W, 6);

    app.report = {
      canvas,
      filename: folio + ".png"
    };

    $("report-image").src = canvas.toDataURL("image/png");

    if (!$("report-dialog").open) {
      $("report-dialog").showModal();
    }
  } catch {
    toast("No se pudo preparar el reporte. Intenta nuevamente.");
  }
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;

  document.body.append(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function saveReport(share = false) {
  if (!app.report) return;

  const report = app.report;

  const blob = await new Promise(resolve =>
    report.canvas.toBlob(resolve, "image/png")
  );

  if (!blob) {
    toast("No se pudo preparar la imagen.");
    return;
  }

  const file = new File(
    [blob],
    report.filename,
    { type: "image/png" }
  );

  if (
    share &&
    navigator.canShare?.({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: "Reporte de recorrido VisionFund"
      });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }

  download(blob, report.filename);

  if (share) {
    toast(
      "Imagen descargada. Puedes adjuntarla en WhatsApp o correo."
    );
  }
}

function exportCSV(kind) {
  const records = filtered(
    kind === "fuel"
      ? derive(app.data)
      : sorted(app.data.maintenance)
  );

  if (!records.length) {
    return toast("No hay registros en este periodo.");
  }

  const rows = [
    [
      ...PROFILE.map(([name]) => name),
      "Fecha y hora",
      "Kilometraje",
      "Litros",
      "Costo MXN",
      "Recorrido km",
      "Rendimiento km/L",
      "Tanque lleno",
      "Servicio",
      "Nota"
    ]
  ];

  for (const r of records) {
    rows.push([
      ...PROFILE.map(([, value]) => value),
      r.date.replace("T", " "),
      r.odometer,
      kind === "fuel" ? r.litersMl / 1000 : "",
      (r.costCents / 100).toFixed(2),
      r.distance ?? "",
      r.efficiency === null || r.efficiency === undefined
        ? ""
        : r.efficiency.toFixed(2),
      kind === "fuel"
        ? r.fullTank ? "Sí" : "No"
        : "",
      r.service || "",
      r.note
    ]);
  }

  const csv = rows
    .map(row =>
      row
        .map(value => {
          let v = String(value);

          if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;

          return '"' + v.replaceAll('"', '""') + '"';
        })
        .join(",")
    )
    .join("\r\n");

  download(
    new Blob(
      ["\ufeff", csv],
      { type: "text/csv;charset=utf-8" }
    ),
    "VisionFund-" +
      kind +
      "-" +
      ($("month").value || "todo") +
      ".csv"
  );
}


function settingSignature(data, kind) {
  return kind === "balance"
    ? JSON.stringify([
        fingerprint(data.settings.fund),
        fundBalance(data)
      ])
    : String(data.settings.nextServiceKm ?? "unset");
}

function openSetting(kind) {
  if (!app.loaded) {
    return toast(
      "Espera a que se cargue la bitácora o pulsa Actualizar."
    );
  }

  app.settingKind = kind;
  app.settingSnapshot = settingSignature(app.data, kind);

  const input = $("setting-value");
  const balance = fundBalance(app.data);

  $("setting-title").textContent = kind === "balance"
    ? "Actualizar saldo disponible"
    : "Próximo servicio";

  $("setting-label").textContent = kind === "balance"
    ? "Saldo disponible actual en pesos"
    : "Kilometraje para el próximo servicio";

  $("setting-description").textContent = kind === "balance"
    ? "Escribe cuánto dinero hay disponible ahora. Los nuevos gastos de combustible y mantenimiento se descontarán de esta cantidad. Los gastos anteriores no se vuelven a descontar."
    : "Este recordatorio se guarda tal como lo escribes. Puedes cambiarlo cuando hayas realizado el servicio.";

  input.min = "0";
  input.max = kind === "balance" ? "10000000" : "9999999";
  input.step = kind === "balance" ? "0.01" : "1";
  input.inputMode = kind === "balance" ? "decimal" : "numeric";

  input.value = kind === "balance"
    ? balance === null ? "" : (balance / 100).toFixed(2)
    : app.data.settings.nextServiceKm ?? "";

  $("setting-error").textContent = "";

  $("settings-dialog").showModal();

  input.focus();
  input.select();
}

async function submitSetting(event) {
  event.preventDefault();

  if (app.busy) return;

  $("setting-error").textContent = "";

  try {
    const kind = app.settingKind;
    const signature = app.settingSnapshot;
    const text = $("setting-value").value;

    const value = kind === "balance"
      ? scaled(text, 2, "el saldo")
      : /^\d+$/.test(text)
        ? Number(text)
        : NaN;

    const cycleId = newId();
    const now = Date.now();

    await mutate(data => {
      if (settingSignature(data, kind) !== signature) {
        throw new Error(
          "Este dato cambió desde que abriste la ventana. Ciérrala y vuelve a pulsar Editar para consultar el valor actual."
        );
      }

      if (kind === "balance") {
        setFund(data, value, cycleId, now);
      } else {
        data.settings.nextServiceKm = value;
      }
    });

    $("settings-dialog").close();

    toast(
      kind === "balance"
        ? "Saldo actualizado en todos tus dispositivos."
        : "Recordatorio de servicio guardado."
    );
  } catch (error) {
    $("setting-error").textContent = error.message;
  }
}

function exportBackup() {
  if (!app.loaded) {
    return toast(
      "Actualiza y espera a que se carguen los registros antes de exportar."
    );
  }

  const payload = {
    format: "visionfund-backup-v2",
    exportedAt: new Date().toISOString(),
    profile: Object.fromEntries(PROFILE),
    data: app.data
  };

  download(
    new Blob(
      [JSON.stringify(payload, null, 2)],
      { type: "application/json" }
    ),
    "VisionFund-respaldo-" +
      localDate().slice(0, 10) +
      ".json"
  );
}

async function importBackup(file) {
  if (!file) return;

  try {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error(
        "El respaldo supera el tamaño permitido de 5 MB."
      );
    }

    const payload = JSON.parse(await file.text());

    if (
      !["visionfund-backup-v1", "visionfund-backup-v2"]
        .includes(payload.format)
    ) {
      throw new Error(
        "Selecciona un respaldo de esta bitácora."
      );
    }

    const restored = payload.format === "visionfund-backup-v1"
      ? upgradeLegacy(payload.data)
      : validateState(payload.data);

    const count =
      Object.keys(restored.fuel).length +
      Object.keys(restored.maintenance).length;

    if (
      !confirm(
        "¿Importar este respaldo con " +
        count +
        " registros? Se agregarán los faltantes. El saldo y el próximo servicio actuales se conservan; si no estaban establecidos, se recuperan del respaldo."
      )
    ) {
      return;
    }

    await mutate(data => {
      for (const kind of ["fuel", "maintenance"]) {
        for (const [id, r] of Object.entries(restored[kind])) {
          if (
            data[kind][id] &&
            fingerprint(data[kind][id]) !== fingerprint(r)
          ) {
            throw new Error(
              "El respaldo tiene una versión diferente de un registro existente. No se sobrescribieron datos."
            );
          }

          data[kind][id] = r;
        }
      }

      if (
        data.settings.nextServiceKm === undefined &&
        restored.settings.nextServiceKm !== undefined
      ) {
        data.settings.nextServiceKm =
          restored.settings.nextServiceKm;
      }

      if (!data.settings.fund && restored.settings.fund) {
        data.settings.fund = { ...restored.settings.fund };
      }
    });

    $("month").value = "";

    render();

    toast("Respaldo importado.");
  } catch (error) {
    toast(error.message);
  } finally {
    $("backup-file").value = "";
  }
}


function init() {
  selectHistory("fuel");
  selectTab("fuel", false);
  $("month").value = "";

  $("vehicle-details").innerHTML = PROFILE
    .map(
      ([label, value]) =>
        "<div><dt>" +
        escapeHTML(label) +
        "</dt><dd>" +
        escapeHTML(value) +
        "</dd></div>"
    )
    .join("");

  for (const kind of ["fuel", "maintenance"]) {
    resetForm(kind);

    $(kind + "-form").addEventListener(
      "submit",
      event => submitRecord(kind, event)
    );
  }

  $("fuel-form").addEventListener("input", updateEstimate);
  $("month").addEventListener("change", render);

  $("all-months").addEventListener("click", () => {
    $("month").value = "";
    render();
  });

  $("refresh").addEventListener("click", () => sync());
  $("backup").addEventListener("click", exportBackup);

  $("restore").addEventListener("click", () => {
    $("backup-file").click();
  });

  $("backup-file").addEventListener("change", event => {
    importBackup(event.target.files[0]);
  });

  $("close-report").addEventListener("click", () => {
    $("report-dialog").close();
  });

  $("download-report").addEventListener("click", () => {
    saveReport();
  });

  $("share-report").addEventListener("click", () => {
    saveReport(true);
  });

  $("print-report").addEventListener("click", () => {
    window.print();
  });

  $("settings-form").addEventListener(
    "submit",
    submitSetting
  );

  $("close-settings").addEventListener("click", () => {
    $("settings-dialog").close();
  });

  document.addEventListener("click", event => {
    const button = event.target.closest("button");

    if (!button || button.disabled) return;

    const d = button.dataset;

    if (d.tab) selectTab(d.tab);
    if (d.history) selectHistory(d.history);

    if (d.now) {
      $(d.now + "-form").elements.date.value = localDate();
      updateEstimate();
    }

    if (d.cancel) resetForm(d.cancel);
    if (d.edit) editRecord(d.edit, d.id);
    if (d.delete) deleteRecord(d.delete, d.id);
    if (d.report) makeReport(d.report, d.id);
    if (d.csv) exportCSV(d.csv);
    if (d.setting) openSetting(d.setting);
  });

  window.addEventListener("online", () => sync());

  window.addEventListener("offline", () => {
    status(
      "Sin conexión. Los cambios requieren conexión para guardarse y aparecer en los otros dispositivos.",
      "error"
    );
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) sync(true);
  });

  if (location.hash.startsWith("#acceso=")) {
    history.replaceState(
      null,
      "",
      location.pathname + location.search
    );
  }

  render();
  sync();

  app.poller = setInterval(() => {
    if (!document.hidden && navigator.onLine !== false) {
      sync(true);
    }
  }, 8000);
}

if (typeof document !== "undefined") init();

if (typeof module !== "undefined") {
  module.exports = {
    scaled,
    validateState,
    validatePlacement,
    chronologyIssues,
    derive,
    sorted,
    localDate,
    app,
    mutate,
    fingerprint,
    emptyData,
    upgradeLegacy,
    mergeLegacy,
    fundBalance,
    setFund,
    placeRecord,
    readDatabase,
    newId,
    sync,
    settingSignature
  };
}

