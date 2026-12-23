/**
 * Strip Programmer (`/program`) — drag or push LEDs across the stone in crisp white (or any color/brightness),
 * select a section type to color & save single or multiple segments, or start completely from scratch.
 */

import {
  BAUD,
  DEFAULT_CONFIG,
  PROG_SECTIONS,
  buildSerialConfigLines,
  clampPixel,
  formatConfigExport,
  loadConfig,
  persistConfig,
} from "./config_shared.js?v=7";

let config = loadConfig();

const $ = (id) => document.getElementById(id);

const SECTION_DEFAULT_HEX = {
  white: "#ffffff",
  crystal1: "#af55ff",
  orb: "#ffeebb",
  crystal2: "#af55ff",
  magma: "#ff5a08",
  emerald: "#23ff69",
  fiber: "#28e6ff",
  hidden: "#ff2323",
};

const QUICK_SWATCHES = [
  { label: "White", hex: "#ffffff" },
  { label: "Warm Orb", hex: "#ffeebb" },
  { label: "Amethyst", hex: "#af55ff" },
  { label: "Magma", hex: "#ff5a08" },
  { label: "Emerald", hex: "#23ff69" },
  { label: "Cyan", hex: "#28e6ff" },
  { label: "Red", hex: "#ff2323" },
];

const els = {
  connectBtn: $("connectBtn"),
  disconnectBtn: $("disconnectBtn"),
  connPill: $("connPill"),
  progModePill: $("progModePill"),
  serialWarn: $("serialWarn"),
  totalLeds: $("totalLeds"),
  startScratchBtn: $("startScratchBtn"),
  previewAllBtn: $("previewAllBtn"),
  offBtn: $("offBtn"),
  triggerBtn: $("triggerBtn"),
  exportBtn: $("exportBtn"),
  resetCfgBtn: $("resetCfgBtn"),
  stripGrid: $("stripGrid"),
  progSelBadge: $("progSelBadge"),
  progStartDec: $("progStartDec"),
  progStartInput: $("progStartInput"),
  progStartInc: $("progStartInc"),
  progEndDec: $("progEndDec"),
  progEndInput: $("progEndInput"),
  progEndInc: $("progEndInc"),
  progFlipBtn: $("progFlipBtn"),
  testColorInput: $("testColorInput"),
  testColorSwatches: $("testColorSwatches"),
  testBriSlider: $("testBriSlider"),
  testBriVal: $("testBriVal"),
  soloModeToggle: $("soloModeToggle"),
  progSectionPills: $("progSectionPills"),
  progAssignPrimaryBtn: $("progAssignPrimaryBtn"),
  progAssignSecondaryBtn: $("progAssignSecondaryBtn"),
  progWhiteBtn: $("progWhiteBtn"),
  savedDeck: $("savedDeck"),
  serialLog: $("serialLog"),
  clearLogBtn: $("clearLogBtn"),
  exportDialog: $("exportDialog"),
  exportText: $("exportText"),
  copyExportBtn: $("copyExportBtn"),
};

/** @type {SerialPort|null} */
let port = null;
let reader = null;
let writer = null;
let readLoopAbort = null;

const state = {
  section: null,         // null => White locator ('W'); otherwise a PROG_SECTIONS key
  previewAll: false,
  solo: false,           // true => hide saved sections behind test light
  testColor: "#ffffff",  // current test light hex color
  testBri: 20,           // 1..100%
  start: 0,
  end: 4,
  dragging: false,
  dragAnchor: 0,
  probeTimer: null,
};

function lastPixelIndex() {
  return Math.max(0, Math.floor(Number(els.totalLeds?.value) || config.totalLeds || 144) - 1);
}

function clamp(n) {
  return clampPixel(n, lastPixelIndex() + 1);
}

function sectionMeta(key = state.section) {
  return PROG_SECTIONS.find((s) => s.key === key) || null;
}

function normalizeHex(hex) {
  const m = String(hex || "").trim().match(/^#?([0-9a-fA-F]{6})$/);
  return m ? `#${m[1].toLowerCase()}` : "#ffffff";
}

function log(line, { err = false } = {}) {
  if (!els.serialLog) return;
  const ts = new Date().toLocaleTimeString();
  const prefix = err ? "[err]" : "";
  els.serialLog.textContent += `${ts} ${prefix}${line}\n`;
  els.serialLog.scrollTop = els.serialLog.scrollHeight;
}

async function writeSerial(text) {
  if (!writer) throw new Error("Not connected");
  if (writer.ready) await writer.ready;
  await writer.write(new TextEncoder().encode(text));
}

async function pushConfigToBoard() {
  if (!writer) return;
  const lines = buildSerialConfigLines(config);
  await writeSerial(`${lines.join("\r\n")}\r\n`);
}

function activeProbeParams() {
  if (state.dragging) {
    return { code: "W", hex: "FFFFFF", bri: state.testBri, solo: state.solo ? 1 : 0 };
  }
  const code = state.section ? (sectionMeta(state.section)?.code || "W") : "W";
  const hex = normalizeHex(state.testColor).slice(1).toUpperCase();
  return { code, hex, bri: state.testBri, solo: state.solo ? 1 : 0 };
}

async function sendProbeNow() {
  if (!writer) return;
  if (state.previewAll) {
    await writeSerial("=Wall\r\n");
    return;
  }
  const s = clamp(state.start);
  const e = clamp(state.end);
  const { code, hex, bri, solo } = activeProbeParams();
  await writeSerial(`=W${s},${e},${code},${bri},${hex},${solo}\r\n`);
}

function scheduleProbeSend() {
  if (!writer) return;
  clearTimeout(state.probeTimer);
  state.probeTimer = setTimeout(() => {
    sendProbeNow().catch((e) => log(e.message, { err: true }));
  }, 35);
}

function updateStatusPills() {
  const linked = Boolean(writer);
  els.connPill.textContent = linked ? "Linked" : "Unlinked";
  els.connPill.className = linked ? "status-chip status-on" : "status-chip status-off";
  els.connectBtn.disabled = linked;
  els.disconnectBtn.disabled = !linked;
  for (const b of [els.previewAllBtn, els.offBtn, els.triggerBtn]) {
    b.disabled = !linked;
  }

  if (state.previewAll) {
    els.progModePill.textContent = "Previewing all saved";
    els.progModePill.className = "status-chip status-on";
    els.previewAllBtn.textContent = "Back to cursor";
  } else if (state.dragging || (!state.section && normalizeHex(state.testColor) === "#ffffff")) {
    els.progModePill.textContent = `Locator: White ${state.testBri}%${state.solo ? " · Solo" : ""}`;
    els.progModePill.className = linked ? "status-chip status-on" : "status-chip status-off";
    els.previewAllBtn.textContent = "Preview all saved";
  } else {
    const meta = sectionMeta(state.section);
    const label = meta ? meta.label : state.testColor.toUpperCase();
    els.progModePill.textContent = `${label} · ${state.testBri}%${state.solo ? " · Solo" : ""}`;
    els.progModePill.className = linked ? "status-chip status-on" : "status-chip status-off";
    els.previewAllBtn.textContent = "Preview all saved";
  }
}

async function startReadLoop() {
  if (!port?.readable) return;
  readLoopAbort = new AbortController();
  reader = port.readable.getReader();
  const dec = new TextDecoder();
  let buf = "";

  try {
    while (!readLoopAbort.signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split(/\r?\n/);
      buf = parts.pop() || "";
      for (const line of parts) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("[mag]")) continue;
        log(trimmed);
      }
    }
  } catch (e) {
    if (!readLoopAbort?.signal.aborted) log(e.message || String(e), { err: true });
  } finally {
    try { reader?.releaseLock(); } catch (_) {}
    reader = null;
  }
}

async function connect() {
  if (!("serial" in navigator)) throw new Error("Web Serial not supported");
  const ports = await navigator.serial.getPorts();
  port = ports[0] || (await navigator.serial.requestPort({}));
  await port.open({ baudRate: BAUD });
  writer = port.writable.getWriter();
  updateStatusPills();
  log("Linked to the relic at 115200 baud");
  startReadLoop();
  await pushConfigToBoard();
  await sendProbeNow();
}

async function disconnect() {
  if (writer) {
    try { await writeSerial("=W\r\n"); } catch (_) {}
  }
  readLoopAbort?.abort();
  readLoopAbort = null;
  try { await writer?.close(); } catch (_) {}
  writer = null;
  try { await reader?.cancel(); } catch (_) {}
  reader = null;
  try { await port?.close(); } catch (_) {}
  port = null;
  updateStatusPills();
  log("Link broken");
}

function ownerMapForStrip() {
  const owners = new Map();
  for (const key of ["emerald", "fiber", "crystal2", "crystal1", "magma", "orb", "hidden"]) {
    for (const r of config[key] || []) {
      const lo = Math.min(clamp(r.start), clamp(r.end));
      const hi = Math.max(clamp(r.start), clamp(r.end));
      for (let i = lo; i <= hi; i++) owners.set(i, key);
    }
  }
  return owners;
}

function renderColorSwatches() {
  if (!els.testColorSwatches) return;
  const cur = normalizeHex(state.testColor);
  els.testColorSwatches.replaceChildren(
    ...QUICK_SWATCHES.map((sw) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "prog-swatch";
      btn.title = sw.label;
      btn.style.background = sw.hex;
      btn.setAttribute("aria-pressed", String(cur === sw.hex));
      btn.addEventListener("click", () => {
        state.testColor = sw.hex;
        state.previewAll = false;
        updateLightControlsUi();
        updateSelectionUi();
        scheduleProbeSend();
      });
      return btn;
    }),
  );
}

function updateLightControlsUi() {
  const hex = normalizeHex(state.testColor);
  state.testColor = hex;
  if (els.testColorInput) els.testColorInput.value = hex;
  if (els.testBriSlider) els.testBriSlider.value = String(state.testBri);
  if (els.testBriVal) els.testBriVal.textContent = `${state.testBri}%`;
  if (els.soloModeToggle) els.soloModeToggle.checked = state.solo;
  document.querySelectorAll(".test-bri-pill").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.bri) === state.testBri));
  });
  renderColorSwatches();
}

function renderSectionPills() {
  const pills = [];

  const whiteBtn = document.createElement("button");
  whiteBtn.type = "button";
  whiteBtn.className = "prog-sec-pill";
  whiteBtn.dataset.sec = "white";
  whiteBtn.setAttribute("aria-pressed", String(state.section === null));
  whiteBtn.innerHTML = `<span class="dot" aria-hidden="true"></span><span>White (locate)</span>`;
  whiteBtn.addEventListener("click", () => {
    state.section = null;
    state.previewAll = false;
    state.testColor = SECTION_DEFAULT_HEX.white;
    renderSectionPills();
    updateLightControlsUi();
    updateSelectionUi();
    scheduleProbeSend();
  });
  pills.push(whiteBtn);

  for (const s of PROG_SECTIONS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "prog-sec-pill";
    btn.dataset.sec = s.key;
    btn.setAttribute("aria-pressed", String(state.section === s.key));
    btn.innerHTML = `<span class="dot" aria-hidden="true"></span><span>${s.label}</span>`;
    btn.addEventListener("click", () => {
      state.section = s.key;
      state.previewAll = false;
      state.testColor = SECTION_DEFAULT_HEX[s.key] || "#ffffff";
      renderSectionPills();
      updateLightControlsUi();
      updateSelectionUi();
      scheduleProbeSend();
    });
    pills.push(btn);
  }

  els.progSectionPills.replaceChildren(...pills);
  updateAssignButtons();
}

function updateAssignButtons() {
  const meta = sectionMeta(state.section);
  const s = clamp(state.start);
  const e = clamp(state.end);
  if (!meta) {
    els.progAssignPrimaryBtn.disabled = true;
    els.progAssignPrimaryBtn.textContent = "Select a section type above to save";
    els.progAssignSecondaryBtn.classList.add("hidden");
    return;
  }
  els.progAssignPrimaryBtn.disabled = false;
  els.progAssignSecondaryBtn.classList.remove("hidden");
  if (meta.multi) {
    els.progAssignPrimaryBtn.textContent = `+ Add ${s}→${e} to ${meta.label}`;
    els.progAssignSecondaryBtn.textContent = `Replace ${meta.label} with ${s}→${e}`;
  } else {
    els.progAssignPrimaryBtn.textContent = `Set ${meta.label} to ${s}→${e}`;
    els.progAssignSecondaryBtn.textContent = `+ Add extra segment to ${meta.label}`;
  }
}

function updateSelectionUi() {
  const s = clamp(state.start);
  const e = clamp(state.end);
  state.start = s;
  state.end = e;
  els.progStartInput.value = String(s);
  els.progEndInput.value = String(e);
  const count = Math.abs(e - s) + 1;
  els.progSelBadge.textContent = `${s} → ${e} (${count} LED${count === 1 ? "" : "s"})`;

  document.querySelectorAll(".prog-width").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.width) === count));
  });

  const lo = Math.min(s, e);
  const hi = Math.max(s, e);
  const activeHex = state.dragging ? "#ffffff" : normalizeHex(state.testColor);

  els.stripGrid.querySelectorAll(".led-cell").forEach((cell) => {
    const idx = Number(cell.dataset.idx);
    const selected = idx >= lo && idx <= hi;
    cell.classList.toggle("is-selected", selected);
    for (const sec of PROG_SECTIONS) cell.classList.remove(`target-${sec.key}`);
    if (selected) {
      cell.style.background = activeHex;
      cell.style.outlineColor = activeHex;
      cell.style.boxShadow = `0 0 12px ${activeHex}cc`;
    } else {
      cell.style.background = "";
      cell.style.outlineColor = "";
      cell.style.boxShadow = "";
    }
  });

  updateAssignButtons();
  updateStatusPills();
}

function renderStripGrid() {
  const total = Math.max(1, Math.min(500, Number(els.totalLeds.value) || config.totalLeds || 144));
  const owners = ownerMapForStrip();
  const rowSize = 24;
  const rows = [];

  for (let rowStart = 0; rowStart < total; rowStart += rowSize) {
    const row = document.createElement("div");
    row.className = "strip-row";

    const label = document.createElement("span");
    label.className = "strip-row-label";
    label.textContent = `${rowStart}–${Math.min(total - 1, rowStart + rowSize - 1)}`;
    row.appendChild(label);

    const rowEnd = Math.min(total, rowStart + rowSize);
    for (let i = rowStart; i < rowEnd; i++) {
      const cell = document.createElement("div");
      cell.className = "led-cell";
      cell.dataset.idx = String(i);
      const owner = owners.get(i);
      if (owner) cell.classList.add(`sec-${owner}`);
      cell.textContent = i % 5 === 0 || i === total - 1 ? String(i) : "";
      cell.title = owner ? `LED ${i} (${owner})` : `LED ${i}`;
      row.appendChild(cell);
    }
    rows.push(row);
  }

  els.stripGrid.replaceChildren(...rows);
  updateSelectionUi();
}

function renderSavedDeck() {
  els.savedDeck.replaceChildren(
    ...PROG_SECTIONS.map((meta) => {
      const card = document.createElement("div");
      card.className = `saved-section-card sec-${meta.key}`;
      const ranges = config[meta.key] || [];
      const bri = meta.key === "hidden" ? "" : `${config.brightness?.[meta.key] ?? 10}%`;

      const head = document.createElement("div");
      head.className = "saved-section-head";
      head.innerHTML = `<span class="saved-title">${meta.label}</span><span class="saved-bri">${bri}</span>`;
      card.appendChild(head);

      const chips = document.createElement("div");
      chips.className = "saved-chips";
      if (!ranges.length) {
        const empty = document.createElement("span");
        empty.className = "saved-empty";
        empty.textContent = "(none)";
        chips.appendChild(empty);
      } else {
        ranges.forEach((r, idx) => {
          const chip = document.createElement("div");
          chip.className = "saved-chip";

          const focusBtn = document.createElement("button");
          focusBtn.type = "button";
          focusBtn.className = "saved-chip-btn";
          focusBtn.textContent = `${r.start} → ${r.end}`;
          focusBtn.title = "Highlight this segment on the strip";
          focusBtn.addEventListener("click", () => {
            state.previewAll = false;
            state.section = meta.key;
            state.testColor = SECTION_DEFAULT_HEX[meta.key] || "#ffffff";
            state.start = clamp(r.start);
            state.end = clamp(r.end);
            renderSectionPills();
            updateLightControlsUi();
            updateSelectionUi();
            scheduleProbeSend();
          });

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "saved-chip-del";
          delBtn.textContent = "×";
          delBtn.title = "Remove segment";
          delBtn.addEventListener("click", () => {
            config[meta.key].splice(idx, 1);
            persistConfig(config);
            renderSavedDeck();
            renderStripGrid();
            pushConfigToBoard()
              .then(() => sendProbeNow())
              .catch((e) => log(e.message, { err: true }));
          });

          chip.append(focusBtn, delBtn);
          chips.appendChild(chip);
        });
      }
      card.appendChild(chips);
      return card;
    }),
  );
}

function setSelection(start, end) {
  state.previewAll = false;
  state.start = clamp(start);
  state.end = clamp(end);
  updateSelectionUi();
  scheduleProbeSend();
}

function pushWindow(delta) {
  const maxIdx = lastPixelIndex();
  const s = clamp(state.start);
  const e = clamp(state.end);
  const span = Math.abs(e - s);
  const forward = s <= e;
  let newLo = (forward ? s : e) + delta;
  newLo = Math.max(0, Math.min(maxIdx - span, newLo));
  const newHi = newLo + span;
  setSelection(forward ? newLo : newHi, forward ? newHi : newLo);
}

async function startFromScratch() {
  if (!confirm("Start from scratch? This clears all saved sections to blank so only your test light runs.")) {
    return;
  }
  for (const s of PROG_SECTIONS) {
    config[s.key] = [];
  }
  persistConfig(config);
  state.previewAll = false;
  state.solo = true;
  state.section = null;
  state.testColor = "#ffffff";
  state.testBri = 20;
  state.start = 0;
  state.end = Math.min(lastPixelIndex(), 4);

  renderSectionPills();
  updateLightControlsUi();
  renderSavedDeck();
  renderStripGrid();
  log("Cleared all sections — starting from scratch in White 20% solo mode");

  if (writer) {
    await pushConfigToBoard();
    await sendProbeNow();
  }
}

async function assignSelection(appendMode) {
  const meta = sectionMeta(state.section);
  if (!meta) return;
  const range = { start: clamp(state.start), end: clamp(state.end) };
  if (!Array.isArray(config[meta.key])) config[meta.key] = [];

  if (appendMode) {
    const dup = config[meta.key].some((r) => Number(r.start) === range.start && Number(r.end) === range.end);
    if (!dup) config[meta.key].push(range);
  } else {
    config[meta.key] = [range];
  }

  persistConfig(config);
  renderSavedDeck();
  renderStripGrid();
  log(`Saved ${range.start}→${range.end} to ${meta.label}`);

  // Reset cursor back to White locator after saving so next drag locates cleanly in white first
  state.section = null;
  state.testColor = "#ffffff";
  renderSectionPills();
  updateLightControlsUi();
  updateSelectionUi();

  if (writer) {
    await pushConfigToBoard();
    await sendProbeNow();
  }
}

function init() {
  if (!("serial" in navigator)) {
    els.serialWarn.classList.remove("hidden");
    els.connectBtn.disabled = true;
  }

  els.totalLeds.value = String(config.totalLeds || 144);
  renderSectionPills();
  updateLightControlsUi();
  renderStripGrid();
  renderSavedDeck();
  updateStatusPills();

  els.connectBtn.addEventListener("click", () => connect().catch((e) => log(e.message, { err: true })));
  els.disconnectBtn.addEventListener("click", () => disconnect().catch((e) => log(e.message, { err: true })));

  els.totalLeds.addEventListener("input", () => {
    config.totalLeds = Number(els.totalLeds.value) || 144;
    persistConfig(config);
    renderStripGrid();
  });

  els.startScratchBtn.addEventListener("click", () => {
    startFromScratch().catch((e) => log(e.message, { err: true }));
  });

  els.previewAllBtn.addEventListener("click", () => {
    state.previewAll = !state.previewAll;
    updateStatusPills();
    pushConfigToBoard()
      .then(() => sendProbeNow())
      .catch((e) => log(e.message, { err: true }));
  });

  els.offBtn.addEventListener("click", () => {
    state.previewAll = false;
    updateStatusPills();
    writeSerial("=W\r\nr").catch((e) => log(e.message, { err: true }));
  });

  els.triggerBtn.addEventListener("click", () => {
    state.previewAll = false;
    updateStatusPills();
    writeSerial("=W\r\nt").catch((e) => log(e.message, { err: true }));
  });

  els.testColorInput.addEventListener("input", () => {
    state.testColor = normalizeHex(els.testColorInput.value);
    state.previewAll = false;
    updateLightControlsUi();
    updateSelectionUi();
    scheduleProbeSend();
  });

  els.testBriSlider.addEventListener("input", () => {
    state.testBri = Math.max(1, Math.min(100, Math.round(Number(els.testBriSlider.value) || 20)));
    state.previewAll = false;
    updateLightControlsUi();
    updateStatusPills();
    scheduleProbeSend();
  });

  document.querySelectorAll(".test-bri-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.testBri = Number(btn.dataset.bri) || 20;
      state.previewAll = false;
      updateLightControlsUi();
      updateStatusPills();
      scheduleProbeSend();
    });
  });

  els.soloModeToggle.addEventListener("change", () => {
    state.solo = Boolean(els.soloModeToggle.checked);
    updateStatusPills();
    scheduleProbeSend();
  });

  els.stripGrid.addEventListener("pointerdown", (e) => {
    const cell = e.target.closest(".led-cell");
    if (!cell) return;
    e.preventDefault();
    const idx = Number(cell.dataset.idx);
    state.dragging = true;
    state.dragAnchor = idx;
    els.stripGrid.setPointerCapture?.(e.pointerId);
    setSelection(idx, idx);
  });

  els.stripGrid.addEventListener("pointermove", (e) => {
    if (!state.dragging) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const cell = hit?.closest?.(".led-cell");
    if (!cell) return;
    const idx = Number(cell.dataset.idx);
    if (idx !== state.end) setSelection(state.dragAnchor, idx);
  });

  const finishDrag = () => {
    if (!state.dragging) return;
    state.dragging = false;
    updateSelectionUi();
    scheduleProbeSend();
  };
  els.stripGrid.addEventListener("pointerup", finishDrag);
  els.stripGrid.addEventListener("pointercancel", finishDrag);

  document.querySelectorAll(".prog-push").forEach((btn) => {
    btn.addEventListener("click", () => pushWindow(Number(btn.dataset.delta)));
  });

  document.querySelectorAll(".prog-width").forEach((btn) => {
    btn.addEventListener("click", () => {
      const w = Number(btn.dataset.width);
      const s = clamp(state.start);
      setSelection(s, Math.min(lastPixelIndex(), s + w - 1));
    });
  });

  els.progStartDec.addEventListener("click", () => setSelection(state.start - 1, state.end));
  els.progStartInc.addEventListener("click", () => setSelection(state.start + 1, state.end));
  els.progEndDec.addEventListener("click", () => setSelection(state.start, state.end - 1));
  els.progEndInc.addEventListener("click", () => setSelection(state.start, state.end + 1));
  els.progFlipBtn.addEventListener("click", () => setSelection(state.end, state.start));

  els.progStartInput.addEventListener("input", () => {
    if (els.progStartInput.value !== "") setSelection(els.progStartInput.value, state.end);
  });
  els.progEndInput.addEventListener("input", () => {
    if (els.progEndInput.value !== "") setSelection(state.start, els.progEndInput.value);
  });

  els.progAssignPrimaryBtn.addEventListener("click", () => {
    const meta = sectionMeta(state.section);
    if (meta) assignSelection(meta.multi).catch((e) => log(e.message, { err: true }));
  });
  els.progAssignSecondaryBtn.addEventListener("click", () => {
    const meta = sectionMeta(state.section);
    if (meta) assignSelection(!meta.multi).catch((e) => log(e.message, { err: true }));
  });
  els.progWhiteBtn.addEventListener("click", () => {
    state.section = null;
    state.previewAll = false;
    state.testColor = "#ffffff";
    renderSectionPills();
    updateLightControlsUi();
    updateSelectionUi();
    scheduleProbeSend();
  });

  els.resetCfgBtn.addEventListener("click", () => {
    if (!confirm("Restore default stone map?")) return;
    config = structuredClone(DEFAULT_CONFIG);
    persistConfig(config);
    els.totalLeds.value = String(config.totalLeds);
    renderSavedDeck();
    renderStripGrid();
    log("Default map restored");
    pushConfigToBoard()
      .then(() => sendProbeNow())
      .catch((e) => log(e.message, { err: true }));
  });

  els.exportBtn.addEventListener("click", () => {
    els.exportText.value = formatConfigExport(config);
    els.exportDialog.showModal();
  });
  els.copyExportBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(els.exportText.value);
    log("Inscription copied");
  });
  els.clearLogBtn.addEventListener("click", () => {
    els.serialLog.textContent = "";
  });

  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || els.exportDialog.open) return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const step = e.shiftKey ? 5 : 1;
      pushWindow(e.key === "ArrowRight" ? step : -step);
      return;
    }
    const k = e.key.toLowerCase();
    if (k === "t" && !els.triggerBtn.disabled) {
      e.preventDefault();
      els.triggerBtn.click();
    } else if (k === "r" && !els.offBtn.disabled) {
      e.preventDefault();
      els.offBtn.click();
    }
  });
}

init();
