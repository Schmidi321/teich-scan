import { zoneVon } from "../kern/auswertung";
import { UEBERLAUF_AUFFAELLIG } from "../kern/pruefung";
import type { Einstellungen, Ergebnis, Raster } from "../kern/typen";

export const FARBE_LAENGS = "#1d4ed8";
export const FARBE_QUER = "#c2410c";

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const v = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Umrechnung Draufsicht (m) ↔ Bildpunkte auf der Karte. */
export interface Massstab {
  px: (a: number) => number;
  py: (b: number) => number;
  zurueck: (x: number, y: number) => [number, number];
  proMeter: number;
}

export function massstab(r: Raster, breitePx: number): Massstab {
  const s = breitePx / r.nx;
  return {
    px: (a) => ((a - r.x0) / r.c) * s,
    py: (b) => (r.ny - (b - r.y0) / r.c) * s,
    zurueck: (x, y) => [r.x0 + (x / s) * r.c, r.y0 + (r.ny - y / s) * r.c],
    proMeter: s / r.c,
  };
}

/**
 * Grundbild (Zonenfarben mit Schummerung und Höhenlinien) als eigenes Canvas in Rasterauflösung.
 * `nurGrube`: Alles außerhalb der Grube bleibt durchsichtig (für den Folienplan).
 */
export function grundbild(r: Raster, erg: Ergebnis, e: Einstellungen, nurGrube = false): HTMLCanvasElement {
  const { nx, ny, glatt, status, c } = r;
  const bild = document.createElement("canvas");
  bild.width = nx;
  bild.height = ny;
  const ctx = bild.getContext("2d")!;
  const data = ctx.createImageData(nx, ny);
  const farben = e.zonen.map((z) => rgb(z.farbe));
  const licht = [-0.5, 0.5, 0.7];
  const ll = Math.hypot(licht[0], licht[1], licht[2]);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const o = ((ny - 1 - j) * nx + i) * 4;
      if (status[k] === 0 || (nurGrube && !erg.maske[k])) continue;
      const h = glatt[k];
      const hx = (glatt[j * nx + Math.min(nx - 1, i + 1)] - glatt[j * nx + Math.max(0, i - 1)]) / (2 * c);
      const hy = (glatt[Math.min(ny - 1, j + 1) * nx + i] - glatt[Math.max(0, j - 1) * nx + i]) / (2 * c);
      const nl = Math.hypot(hx, hy, 1);
      const d = (-hx * licht[0] - hy * licht[1] + licht[2]) / (nl * ll);
      const schatten = Number.isFinite(d) ? 0.62 + 0.38 * Math.max(0, d) : 1;
      let f: [number, number, number];
      if (erg.maske[k]) {
        const z = zoneVon(erg.bezug - h, e.zonen, e.wasserspiegel);
        f = z < 0 ? [176, 168, 150] : farben[z];
        if (status[k] === 2 && (i + (ny - j)) % 8 < 3) f = [220, 38, 38];
      } else {
        f = status[k] === 2 ? [220, 38, 38] : [214, 206, 186];
      }
      // Höhenlinien alle 10 cm, jede fünfte kräftiger. Nur an Böschungen: Auf ebenen Stufen würde das Messrauschen sie zerfransen.
      let linie = 1;
      if (erg.maske[k] && hx * hx + hy * hy > 0.04) {
        const band = Math.floor((erg.bezug - h) / 0.1);
        const rechts = Math.floor((erg.bezug - glatt[j * nx + Math.min(nx - 1, i + 1)]) / 0.1);
        const oben = Math.floor((erg.bezug - glatt[Math.min(ny - 1, j + 1) * nx + i]) / 0.1);
        if (Number.isFinite(band) && Number.isFinite(rechts) && Number.isFinite(oben) && (band !== rechts || band !== oben)) {
          linie = Math.max(band, rechts, oben) % 5 === 0 ? 0.62 : 0.84;
        }
      }
      data.data[o] = f[0] * schatten * linie;
      data.data[o + 1] = f[1] * schatten * linie;
      data.data[o + 2] = f[2] * schatten * linie;
      data.data[o + 3] = erg.maske[k] ? 255 : 200;
    }
  }
  ctx.putImageData(data, 0, 0);
  return bild;
}

function linie(ctx: CanvasRenderingContext2D, m: Massstab, a: [number, number], b: [number, number], farbe: string, text: string) {
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(m.px(a[0]), m.py(a[1]));
  ctx.lineTo(m.px(b[0]), m.py(b[1]));
  ctx.stroke();
  ctx.strokeStyle = farbe;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  for (const p of [a, b]) {
    ctx.fillStyle = farbe;
    ctx.beginPath();
    ctx.arc(m.px(p[0]), m.py(p[1]), 4, 0, 2 * Math.PI);
    ctx.fill();
  }
  etikett(ctx, m.px(b[0]) + 6, m.py(b[1]) - 6, text, farbe);
}

function etikett(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, farbe: string) {
  ctx.font = "600 12px system-ui, sans-serif";
  const w = ctx.measureText(text).width + 10;
  const bx = Math.min(Math.max(2, x), ctx.canvas.width / devicePixelRatio - w - 2);
  const by = Math.min(Math.max(2, y - 18), ctx.canvas.height / devicePixelRatio - 22);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.beginPath();
  ctx.roundRect(bx, by, w, 20, 4);
  ctx.fill();
  ctx.fillStyle = farbe;
  ctx.fillText(text, bx + 5, by + 14);
}

const m2 = (x: number) => x.toFixed(2).replace(".", ",");

/** Was der Nutzer auf der Karte angetippt hat. */
export interface KartenExtra {
  /** Stelle, deren Tiefe gerade angezeigt wird. */
  marke: [number, number] | null;
  /** Ein oder zwei Punkte der Messstrecke. */
  messung: [number, number][];
}

export const FARBE_MESSEN = "#7c3aed";
export const FARBE_UEBERLAUF = "#b45309";

/** Ganze Karte zeichnen. Gibt den Maßstab zurück (für Klicks und Mauszeiger). */
export function karteZeichnen(canvas: HTMLCanvasElement, r: Raster, erg: Ergebnis, e: Einstellungen, bild: HTMLCanvasElement, extra?: KartenExtra): Massstab {
  const breite = canvas.clientWidth || 600;
  const hoehe = Math.round((breite * r.ny) / r.nx);
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(breite * dpr);
  canvas.height = Math.round(hoehe * dpr);
  canvas.style.height = `${hoehe}px`;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, breite, hoehe);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bild, 0, 0, breite, hoehe);
  const m = massstab(r, breite);

  // Umriss
  ctx.strokeStyle = "#1f2937";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  const k = erg.kontur;
  for (let i = 0; i < k.length; i += 4) {
    ctx.moveTo(m.px(k[i]), m.py(k[i + 1]));
    ctx.lineTo(m.px(k[i + 2]), m.py(k[i + 3]));
  }
  ctx.stroke();

  // Lage der Folie: Rechteck um die Grube plus Randzugabe, in Folienrichtung
  const { mitte, winkel, laenge, breite: rb } = erg.rechteck;
  const ux = Math.cos(winkel), uy = Math.sin(winkel);
  const hl = laenge / 2 + e.randzugabe, hb = rb / 2 + e.randzugabe;
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([su, sv], i) => {
    const x = mitte[0] + su * hl * ux - sv * hb * uy;
    const y = mitte[1] + su * hl * uy + sv * hb * ux;
    if (i === 0) ctx.moveTo(m.px(x), m.py(y));
    else ctx.lineTo(m.px(x), m.py(y));
  });
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);

  linie(ctx, m, erg.profilLaengs.start, erg.profilLaengs.ende, FARBE_LAENGS, `Längsschnitt ${m2(erg.profilLaengs.laenge)} m`);
  linie(ctx, m, erg.profilQuer.start, erg.profilQuer.ende, FARBE_QUER, `Querschnitt ${m2(erg.profilQuer.laenge)} m`);

  // Tiefster Punkt
  const tx = m.px(erg.tiefePunkt[0]), ty = m.py(erg.tiefePunkt[1]);
  ctx.fillStyle = "#111827";
  ctx.beginPath();
  ctx.moveTo(tx, ty + 6);
  ctx.lineTo(tx - 6, ty - 5);
  ctx.lineTo(tx + 6, ty - 5);
  ctx.closePath();
  ctx.fill();
  etikett(ctx, tx + 8, ty + 4, `tiefste Stelle ${Math.round(erg.tiefeMax * 100)} cm`, "#111827");

  // Überlaufstelle: Hier läuft das Wasser zuerst über den Rand.
  // Nur wenn der Rand dort merklich tiefer liegt: Auf ebenem Rand wäre die Stelle zufällig.
  const ue = erg.pruefung.ueberlauf;
  if (ue && erg.bezug - ue.hoehe > UEBERLAUF_AUFFAELLIG) {
    const x = m.px(ue.punkt[0]), y = m.py(ue.punkt[1]);
    ctx.fillStyle = FARBE_UEBERLAUF;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    etikett(ctx, x + 8, y - 6, "Überlauf", FARBE_UEBERLAUF);
  }

  // Angetippte Randpunkte
  for (const p of e.randpunkte) {
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(m.px(p.a), m.py(p.b), 6, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }

  // Angetippte Stelle
  if (extra?.marke) {
    const x = m.px(extra.marke[0]), y = m.py(extra.marke[1]);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Messstrecke
  if (extra && extra.messung.length > 0) {
    const [a, b] = extra.messung;
    if (b) linie(ctx, m, a, b, FARBE_MESSEN, `${m2(Math.hypot(b[0] - a[0], b[1] - a[1]))} m`);
    else {
      ctx.fillStyle = FARBE_MESSEN;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(m.px(a[0]), m.py(a[1]), 6, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Maßstab 1 m
  const x0 = 12, y0 = hoehe - 14;
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fillRect(x0 - 6, y0 - 18, m.proMeter + 12, 26);
  ctx.fillStyle = "#111827";
  ctx.fillRect(x0, y0, m.proMeter, 3);
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.fillText("1 m", x0, y0 - 5);
  return m;
}
