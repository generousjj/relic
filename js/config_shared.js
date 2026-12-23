/**
 * Shared Relic prop configuration, serial formatting, and config.h exporter.
 * Used by both `/` (control panel) and `/program` (strip programmer).
 */

export const BAUD = 115200;
export const STORAGE_KEY = "relic-prop-config-v4";

export const DEFAULT_CONFIG = {
  totalLeds: 144,
  triggerThreshold: 1.5,
  releaseThreshold: 1.2,
  brightnessPct: 5,
  brightness: {
    orb: 25,
    magma: 15,
    crystal1: 5,
    crystal2: 5,
    fiber: 25,
    emerald: 15,
  },
  orb: [{ start: 26, end: 34 }],
  magma: [
    { start: 62, end: 76 },
    { start: 82, end: 88 },
    { start: 104, end: 92 },
  ],
  crystal1: [{ start: 9, end: 13 }],
  crystal2: [{ start: 50, end: 52 }],
  fiber: [],
  emerald: [{ start: 118, end: 142 }],
  hidden: [],
};

export const PROG_SECTIONS = [
  { key: "crystal1", label: "Crystal I", code: "C", multi: false },
  { key: "orb", label: "Orb (Hand)", code: "O", multi: false },
  { key: "crystal2", label: "Crystal II", code: "D", multi: false },
  { key: "magma", label: "Molten Cracks", code: "M", multi: true },
  { key: "emerald", label: "Emerald (Green)", code: "E", multi: true },
  { key: "fiber", label: "Fiber (5-Strand)", code: "F", multi: false },
  { key: "hidden", label: "Sealed / Dark", code: "H", multi: true },
];

export function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const conf = { ...DEFAULT_CONFIG, ...parsed };
      conf.brightness = { ...DEFAULT_CONFIG.brightness, ...(parsed.brightness || {}) };
      if (!parsed.emerald && Array.isArray(conf.magma)) {
        conf.magma = conf.magma.filter((r) => !(r.start === 123 && r.end === 143));
      }
      return conf;
    }
  } catch (_) { /* ignore */ }
  return structuredClone(DEFAULT_CONFIG);
}

export function persistConfig(conf) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(conf));
}

export function normalizeBrightness(pct) {
  const n = Number(pct);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : 5;
}

export function clampPixel(n, totalLeds = 144) {
  const last = Math.max(0, Math.floor(Number(totalLeds) || 144) - 1);
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return 0;
  return Math.min(Math.floor(v), last);
}

export function rangesPayload(ranges, totalLeds = 144) {
  return (ranges || []).map((r) => `${clampPixel(r.start, totalLeds)},${clampPixel(r.end, totalLeds)}`).join(";");
}

export function buildSerialConfigLines(conf) {
  const bri = conf.brightness || DEFAULT_CONFIG.brightness;
  const total = conf.totalLeds || 144;
  return [
    `=T${conf.triggerThreshold}`,
    `=R${conf.releaseThreshold}`,
    `=BO${bri.orb ?? 10}`,
    `=BM${bri.magma ?? 15}`,
    `=BC${bri.crystal1 ?? 5}`,
    `=BD${bri.crystal2 ?? 5}`,
    `=BF${bri.fiber ?? 25}`,
    `=BE${bri.emerald ?? 10}`,
    `=O${rangesPayload(conf.orb, total)}`,
    `=M${rangesPayload(conf.magma, total)}`,
    `=C${rangesPayload(conf.crystal1, total)}`,
    `=D${rangesPayload(conf.crystal2, total)}`,
    `=F${rangesPayload(conf.fiber, total)}`,
    `=E${rangesPayload(conf.emerald, total)}`,
    `=H${rangesPayload(conf.hidden, total)}`,
  ];
}

function rangesToCpp(name, ranges) {
  if (!ranges.length) {
    return `static const LedRange ${name}[] = {\n  // (none)\n};`;
  }
  const lines = ranges.map((r) => `  {${r.start}, ${r.end}},`);
  return `static const LedRange ${name}[] = {\n${lines.join("\n")}\n};`;
}

export function formatConfigExport(conf) {
  const bri = conf.brightness || DEFAULT_CONFIG.brightness;
  return `// --- Relic export (${new Date().toISOString().slice(0, 10)}) ---
// BTF-LIGHTING WS2812B ECO · 144 LEDs/m · GRB · paste into config.h

static const uint16_t TOTAL_LEDS = ${conf.totalLeds};

${rangesToCpp("ORB_RANGES", conf.orb || [])}
static const uint8_t ORB_RANGE_COUNT = sizeof(ORB_RANGES) / sizeof(ORB_RANGES[0]);

${rangesToCpp("MAGMA_RANGES", conf.magma || [])}
static const uint8_t MAGMA_RANGE_COUNT = sizeof(MAGMA_RANGES) / sizeof(MAGMA_RANGES[0]);

${rangesToCpp("CRYSTAL_1_RANGES", conf.crystal1 || [])}
static const uint8_t CRYSTAL_1_RANGE_COUNT =
    sizeof(CRYSTAL_1_RANGES) / sizeof(CRYSTAL_1_RANGES[0]);

${rangesToCpp("CRYSTAL_2_RANGES", conf.crystal2 || [])}
static const uint8_t CRYSTAL_2_RANGE_COUNT =
    sizeof(CRYSTAL_2_RANGES) / sizeof(CRYSTAL_2_RANGES[0]);

${rangesToCpp("FIBER_RANGES", conf.fiber || [])}
static const uint8_t FIBER_RANGE_COUNT =
    sizeof(FIBER_RANGES) / sizeof(FIBER_RANGES[0]);

${rangesToCpp("EMERALD_RANGES", conf.emerald || [])}
static const uint8_t EMERALD_RANGE_COUNT =
    sizeof(EMERALD_RANGES) / sizeof(EMERALD_RANGES[0]);

${rangesToCpp("HIDDEN_RANGES", conf.hidden || [])}
static const uint8_t HIDDEN_RANGE_COUNT =
    sizeof(HIDDEN_RANGES) / sizeof(HIDDEN_RANGES[0]);

static const float MAGNET_TRIGGER_THRESHOLD = ${conf.triggerThreshold}f;
static const float MAGNET_RELEASE_THRESHOLD = ${conf.releaseThreshold}f;

// Per-section brightness (0-100%)
static const uint8_t BRIGHTNESS_ORB      = ${bri.orb ?? 10};
static const uint8_t BRIGHTNESS_MAGMA    = ${bri.magma ?? 15};
static const uint8_t BRIGHTNESS_CRYSTAL1 = ${bri.crystal1 ?? 5};
static const uint8_t BRIGHTNESS_CRYSTAL2 = ${bri.crystal2 ?? 5};
static const uint8_t BRIGHTNESS_FIBER    = ${bri.fiber ?? 25};
static const uint8_t BRIGHTNESS_EMERALD  = ${bri.emerald ?? 10};
`;
}
