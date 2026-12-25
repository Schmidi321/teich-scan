import { NUTZUNG, type Nutzung } from "./kern/material";
import type { Einstellungen, Preise, Zone } from "./kern/typen";

/** NaturaGart-Pflanzzonen wie im Teichplaner (blender-3d, PL_ZONES): Wassertiefe ab dem Wasserspiegel. */
export const ZONEN_VORGABE: Zone[] = [
  { name: "Uferrand", bis: 0, farbe: "#d9e7b0" },
  { name: "Sumpfzone", bis: 0.2, farbe: "#a9d18e" },
  { name: "Flachwasserzone", bis: 0.5, farbe: "#7fc3b0" },
  { name: "Seerosenzone", bis: 1.0, farbe: "#6aa6c8" },
  { name: "Tiefzone", bis: null, farbe: "#4a7ea6" },
];

export const VORGABE: Einstellungen = {
  randzugabe: 0.5,
  zuschlag: 0.03,
  schwelle: 0.03,
  bezugKorrektur: 0,
  randpunkte: [],
  glaettung: 0.01,
  wasserspiegel: 0.1,
  substrat: 0.1,
  nutzung: "natur",
  schlauch: 20,
  preise: { folie: 0, vlies: 0, ufermatte: 0, substrat: 0, pflanze: 0 },
  zonen: ZONEN_VORGABE,
};

const SPEICHER = "teich-scan-einstellungen";
const FARBE = /^#[0-9a-f]{6}$/i;

/** Zahl aus dem Speicher nur übernehmen, wenn sie eine ist, und auf den erlaubten Bereich begrenzen. */
const zahl = (v: unknown, min: number, max: number, sonst: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : sonst;

export function zonenSortieren(zonen: Zone[]) {
  zonen.sort((a, b) => (a.bis ?? Infinity) - (b.bis ?? Infinity));
  zonen.forEach((z, i) => {
    if (i === zonen.length - 1) z.bis = null;
    else if (z.bis === null) z.bis = 1;
  });
}

function zonenPruefen(v: unknown): Zone[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 12) return null;
  const zonen: Zone[] = [];
  for (const roh of v) {
    if (!roh || typeof roh !== "object") return null;
    const { name, bis, farbe } = roh as Record<string, unknown>;
    if (typeof name !== "string" || typeof farbe !== "string" || !FARBE.test(farbe)) return null;
    if (bis !== null && (typeof bis !== "number" || !Number.isFinite(bis) || bis < 0 || bis > 10)) return null;
    zonen.push({ name: name.slice(0, 40), bis: bis as number | null, farbe });
  }
  zonenSortieren(zonen);
  return zonen;
}

/** Gespeicherte Einstellungen lesen. Jeder Wert wird geprüft, Unbekanntes fällt weg. */
export function einstellungenLaden(): Einstellungen {
  const e = structuredClone(VORGABE);
  try {
    const s: unknown = JSON.parse(localStorage.getItem(SPEICHER) ?? "null");
    if (!s || typeof s !== "object") return e;
    const r = s as Record<string, unknown>;
    e.randzugabe = zahl(r.randzugabe, 0, 2, e.randzugabe);
    e.zuschlag = zahl(r.zuschlag, 0, 0.2, e.zuschlag);
    e.schwelle = zahl(r.schwelle, 0.005, 0.3, e.schwelle);
    e.bezugKorrektur = zahl(r.bezugKorrektur, -1, 1, e.bezugKorrektur);
    e.glaettung = zahl(r.glaettung, 0, 0.1, e.glaettung);
    e.wasserspiegel = zahl(r.wasserspiegel, 0, 0.5, e.wasserspiegel);
    e.substrat = zahl(r.substrat, 0, 0.5, e.substrat);
    e.schlauch = zahl(r.schlauch, 1, 200, e.schlauch);
    if (typeof r.nutzung === "string" && Object.hasOwn(NUTZUNG, r.nutzung)) e.nutzung = r.nutzung as Nutzung;
    // Ältere Speicherstände (ohne Wasserspiegel) hatten vorläufige Zonen ab der Oberkante: dann bleiben die NaturaGart-Zonen.
    if (typeof r.wasserspiegel === "number") e.zonen = zonenPruefen(r.zonen) ?? e.zonen;
    if (r.preise && typeof r.preise === "object") {
      const p = r.preise as Record<string, unknown>;
      for (const k of Object.keys(e.preise) as (keyof Preise)[]) e.preise[k] = zahl(p[k], 0, 100000, 0);
    }
  } catch {
    /* ohne Speicher geht es auch */
  }
  return e;
}

export function einstellungenSpeichern(e: Einstellungen) {
  try {
    const { randpunkte: _r, ...rest } = e;
    localStorage.setItem(SPEICHER, JSON.stringify(rest));
  } catch {
    /* ohne Speicher geht es auch */
  }
}
