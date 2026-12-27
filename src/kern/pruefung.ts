import type { Raster } from "./typen";

/** Ab diesem Abstand zur Oberkante (m) gilt der Überlauf als auffällig und wird auf der Karte markiert. */
export const UEBERLAUF_AUFFAELLIG = 0.02;

/** Zusätzliche Prüfungen der Grube: steile Wände und die Stelle, an der das Wasser zuerst überläuft. */
export interface Pruefung {
  /** Wandfläche in m² (echte Fläche, nicht von oben gesehen), die steiler ist als 45° bzw. 60°. */
  steil: { ab45: number; ab60: number };
  /**
   * Überlauf: Bis zu dieser Höhe kann das Wasser steigen, dann läuft es an `punkt` über den Rand.
   * null, wenn die Grube an den Rand des Scans stößt (dort ist der Rand nicht bekannt).
   */
  ueberlauf: { hoehe: number; punkt: [number, number] } | null;
}

const TAN45 = 1;
const TAN60 = Math.sqrt(3);

/**
 * Steile Wände: Neigung je Zelle aus dem Höhenunterschied über ±2 Zellen (bei 2-cm-Raster 8 cm Abstand,
 * damit Messrauschen keine Scheinwände ergibt). Gezählt wird die echte Fläche der Zelle am Hang, in der Grube
 * und zwei Zellen darum herum: Eine senkrechte Wand steht von oben gesehen genau auf der Randlinie.
 */
export function steileWaende(r: Raster, maske: Uint8Array, hf: Float32Array): Pruefung["steil"] {
  const { nx, ny, c } = r;
  const zelle = c * c;
  const nahe = new Uint8Array(maske.length);
  for (let k = 0; k < maske.length; k++) {
    if (!maske[k]) continue;
    const i = k % nx, j = (k - i) / nx;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const ii = i + di, jj = j + dj;
      if (ii >= 0 && jj >= 0 && ii < nx && jj < ny) nahe[jj * nx + ii] = 1;
    }
  }
  let ab45 = 0, ab60 = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!nahe[k]) continue;
      const i0 = Math.max(0, i - 2), i1 = Math.min(nx - 1, i + 2);
      const j0 = Math.max(0, j - 2), j1 = Math.min(ny - 1, j + 2);
      const gx = (hf[j * nx + i1] - hf[j * nx + i0]) / ((i1 - i0) * c);
      const gy = (hf[j1 * nx + i] - hf[j0 * nx + i]) / ((j1 - j0) * c);
      const g = Math.hypot(gx, gy);
      if (!Number.isFinite(g) || g <= TAN45) continue;
      const flaeche = zelle * Math.sqrt(1 + g * g);
      ab45 += flaeche;
      if (g > TAN60) ab60 += flaeche;
    }
  }
  return { ab45, ab60 };
}

/**
 * Überlaufstelle: Vom tiefsten Punkt aus steigt das Wasser. Es breitet sich immer zuerst über die niedrigste
 * erreichbare Zelle aus. Sobald es den Rand des Scans erreicht, ist es übergelaufen: Der höchste Punkt auf diesem
 * Weg ist die Überlaufstelle, seine Höhe der höchste mögliche Wasserstand.
 */
export function ueberlauf(r: Raster, start: number): Pruefung["ueberlauf"] {
  const { nx, ny, glatt, status, c, x0, y0 } = r;
  if (start < 0 || start >= glatt.length || status[start] === 0 || Number.isNaN(glatt[start])) return null;
  const besucht = new Uint8Array(nx * ny);
  // Von welcher Zelle aus das Wasser eine Zelle erreicht hat: damit lässt sich der Weg zurückverfolgen.
  const woher = new Int32Array(nx * ny).fill(-1);
  // Stapel, der immer die niedrigste Zelle zuerst herausgibt.
  const zellen: number[] = [];
  const rein = (k: number, von: number) => {
    besucht[k] = 1;
    woher[k] = von;
    let n = zellen.push(k) - 1;
    while (n > 0) {
      const eltern = (n - 1) >> 1;
      if (glatt[zellen[eltern]] <= glatt[zellen[n]]) break;
      [zellen[eltern], zellen[n]] = [zellen[n], zellen[eltern]];
      n = eltern;
    }
  };
  const raus = () => {
    const oben = zellen[0];
    const letzte = zellen.pop()!;
    if (zellen.length) {
      zellen[0] = letzte;
      let n = 0;
      for (;;) {
        const l = 2 * n + 1, re = l + 1;
        let m = n;
        if (l < zellen.length && glatt[zellen[l]] < glatt[zellen[m]]) m = l;
        if (re < zellen.length && glatt[zellen[re]] < glatt[zellen[m]]) m = re;
        if (m === n) break;
        [zellen[m], zellen[n]] = [zellen[n], zellen[m]];
        n = m;
      }
    }
    return oben;
  };

  let pegel = -Infinity;
  /**
   * Die Überlaufstelle ist der höchste Punkt auf dem Weg des Wassers nach draußen. Liegen mehrere Zellen etwa
   * gleich hoch (eine Rinne, ebenes Gelände), zählt die, die der Grube am nächsten ist: der Grubenrand.
   */
  const ergebnis = (ende: number): Pruefung["ueberlauf"] => {
    let sattel = ende;
    for (let k = ende; k >= 0; k = woher[k]) if (glatt[k] >= pegel - 0.005) sattel = k;
    const i = sattel % nx, j = (sattel - i) / nx;
    return { hoehe: pegel, punkt: [x0 + (i + 0.5) * c, y0 + (j + 0.5) * c] };
  };
  rein(start, -1);
  while (zellen.length) {
    const k = raus();
    if (glatt[k] > pegel) pegel = glatt[k];
    const i = k % nx, j = (k - i) / nx;
    if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) return ergebnis(k);
    for (const n of [k - 1, k + 1, k - nx, k + nx]) {
      if (status[n] === 0 || Number.isNaN(glatt[n])) return ergebnis(k);
      if (!besucht[n]) rein(n, k);
    }
  }
  return null;
}
