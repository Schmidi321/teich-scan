import { hoeheAn, zoneVon } from "../kern/auswertung";
import { aktion, z, type KartenModus } from "../zustand";
import { $, cm, esc, komma } from "./hilfen";

const HILFE: Record<KartenModus, string> = {
  ansehen: "Tippe auf die Karte, um die Tiefe an einer Stelle zu sehen.",
  messen: "Tippe zwei Punkte an, um die Strecke dazwischen zu messen.",
  rand: "Tippe Punkte auf dem Gelände direkt am Grubenrand an, wo später die Wasserlinie sein soll. Ihr Mittelwert wird zur Oberkante.",
};

/** Was an einer Stelle der Karte liegt, als kurze Zeile. */
function stelleText(p: [number, number]): string {
  const r = z.raster!, e = z.erg!, einst = z.einst;
  const h = hoeheAn(r, p[0], p[1]);
  if (Number.isNaN(h)) return "Hier wurde nichts gescannt.";
  const t = e.bezug - h;
  const i = Math.floor((p[0] - r.x0) / r.c), j = Math.floor((p[1] - r.y0) / r.c);
  const drin = e.maske[j * r.nx + i] === 1;
  if (!drin) return `<b>Gelände</b> · ${t >= 0 ? `${cm(t)} unter` : `${cm(-t)} über`} der Oberkante`;
  const w = t - einst.wasserspiegel;
  const zo = zoneVon(t, einst.zonen, einst.wasserspiegel);
  const name = zo >= 0 ? esc(einst.zonen[zo].name) : "in der Grube";
  if (t < 0) return `<b>${cm(-t)}</b> über der Oberkante · in der Grube`;
  return w > 0
    ? `<b>${cm(w)}</b> Wassertiefe · ${name}<br>${cm(t)} unter der Oberkante`
    : `<b>${cm(t)}</b> unter der Oberkante · ${name}<br>über dem Wasserspiegel`;
}

function messText(): string {
  const [a, b] = z.messung;
  if (!a) return HILFE.messen;
  if (!b) return "Jetzt den zweiten Punkt antippen.";
  const ha = hoeheAn(z.raster!, a[0], a[1]), hb = hoeheAn(z.raster!, b[0], b[1]);
  const hoehe = Number.isNaN(ha) || Number.isNaN(hb) ? "" : ` · Höhenunterschied ${cm(Math.abs(ha - hb))}`;
  return `<b>${komma(Math.hypot(b[0] - a[0], b[1] - a[1]))} m</b> waagerechte Strecke${hoehe}<br>Tippe erneut, um neu zu messen.`;
}

export function kartenHilfeZeigen() {
  $("zeiger").innerHTML = z.kartenModus === "messen" ? messText() : z.kartenModus === "ansehen" && z.marke && z.erg ? stelleText(z.marke) : esc(HILFE[z.kartenModus]);
}

export function kartenWerkzeugEinrichten() {
  const karte = $<HTMLCanvasElement>("karte");
  const punkt = (ev: MouseEvent): [number, number] | null => {
    if (!z.mass || !z.raster || !z.erg) return null;
    const r = karte.getBoundingClientRect();
    return z.mass.zurueck(ev.clientX - r.left, ev.clientY - r.top);
  };

  // Mit der Maus reicht Darüberfahren, auf dem iPhone zählt das Antippen.
  karte.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse" || z.kartenModus !== "ansehen" || z.marke) return;
    const p = punkt(ev);
    if (p) $("zeiger").innerHTML = stelleText(p);
  });

  karte.addEventListener("click", (ev) => {
    const p = punkt(ev);
    if (!p) return;
    if (z.kartenModus === "ansehen") {
      z.marke = p;
    } else if (z.kartenModus === "messen") {
      z.messung = z.messung.length >= 2 ? [p] : [...z.messung, p];
    } else {
      if (Number.isNaN(hoeheAn(z.raster!, p[0], p[1]))) return;
      z.einst.randpunkte.push({ a: p[0], b: p[1] });
      void aktion.rechnen();
      return;
    }
    aktion.zeichnen();
    kartenHilfeZeigen();
  });

  $("karten-modus").addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button[data-modus]");
    const modus = b?.dataset.modus as KartenModus | undefined;
    if (!modus || !(modus in HILFE)) return;
    z.kartenModus = modus;
    z.marke = null;
    if (modus !== "messen") z.messung = [];
    for (const k of $("karten-modus").querySelectorAll("button")) k.setAttribute("aria-pressed", String(k === b));
    aktion.zeichnen();
    kartenHilfeZeigen();
  });

  $("randweg").addEventListener("click", () => {
    z.einst.randpunkte = [];
    void aktion.rechnen();
  });
  kartenHilfeZeigen();
}
