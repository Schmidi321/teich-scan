import type { Netz, Raster } from "./typen";

/** Höchstens so viele Zellen, sonst wird das Raster gröber (Speicher und Rechenzeit). */
const MAX_ZELLEN = 3_000_000;

/**
 * Netz von oben in ein Höhenraster legen. Je Zelle zählt der höchste Punkt der Oberfläche:
 * an senkrechten Stufen bleibt die Kante scharf, Überhänge gehen verloren (die Folie liegt ohnehin oben auf).
 */
export function rastern(netz: Netz, zelleWunsch = 0.02): Raster {
  const p = netz.pos;
  const ix = netz.idx;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] < minX) minX = p[i];
    if (p[i] > maxX) maxX = p[i];
    if (p[i + 1] < minY) minY = p[i + 1];
    if (p[i + 1] > maxY) maxY = p[i + 1];
  }
  if (!Number.isFinite(minX)) { minX = minY = 0; maxX = maxY = 1; }
  const w = maxX - minX, d = maxY - minY;
  const c = Math.max(zelleWunsch, Math.sqrt((w * d) / MAX_ZELLEN));
  const nx = Math.floor(w / c) + 1;
  const ny = Math.floor(d / c) + 1;
  const x0 = minX, y0 = minY;
  const h = new Float32Array(nx * ny).fill(NaN);
  /** Zelle wurde nur über Eckpunkte gefüllt (dann dürfen weitere Eckpunkte sie erhöhen). */
  const leerVorher = new Uint8Array(nx * ny);

  const setzen = (k: number, v: number) => {
    if (!(v <= h[k])) h[k] = v;
  };

  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, q = ix[t + 2] * 3;
    const ax = p[a], ay = p[a + 1], ah = p[a + 2];
    const bx = p[b], by = p[b + 1], bh = p[b + 2];
    const cx = p[q], cy = p[q + 1], ch = p[q + 2];
    const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(det) < 1e-12) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x0) / c - 0.5));
    const i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / c - 0.5));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - y0) / c - 0.5));
    const j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - y0) / c - 0.5));
    for (let j = j0; j <= j1; j++) {
      const py = y0 + (j + 0.5) * c;
      for (let i = i0; i <= i1; i++) {
        const px = x0 + (i + 0.5) * c;
        const w1 = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / det;
        const w2 = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / det;
        const w0 = 1 - w1 - w2;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        setzen(j * nx + i, w0 * ah + w1 * bh + w2 * ch);
      }
    }
  }
  // Sehr kleine Dreiecke treffen keine Zellmitte: dann zählen ihre Eckpunkte. Nur für sonst leere Zellen,
  // damit Punkte an Stufenkanten die Zelle nicht nach oben ziehen; lose Punkte ohne Dreieck zählen nicht.
  const benutzt = new Uint8Array(p.length / 3);
  for (let t = 0; t < ix.length; t++) benutzt[ix[t]] = 1;
  for (let v = 0; v < benutzt.length; v++) {
    if (!benutzt[v]) continue;
    const i = v * 3;
    const ci = Math.min(nx - 1, Math.floor((p[i] - x0) / c));
    const cj = Math.min(ny - 1, Math.floor((p[i + 1] - y0) / c));
    const k = cj * nx + ci;
    if (Number.isNaN(h[k]) || leerVorher[k]) { leerVorher[k] = 1; setzen(k, p[i + 2]); }
  }

  const status = statusBestimmen(h, nx, ny);
  const gefuellt = loecherFuellen(h, status, nx, ny);
  const glatt = median3(gefuellt, status, nx, ny);
  return { x0, y0, c, nx, ny, h, glatt, status };
}

/** Nicht erfasste Zellen, die über andere nicht erfasste Zellen den Rand erreichen, liegen außerhalb des Scans. Der Rest sind Löcher. */
function statusBestimmen(h: Float32Array, nx: number, ny: number): Uint8Array {
  const status = new Uint8Array(nx * ny);
  const queue = new Int32Array(nx * ny);
  let kopf = 0, ende = 0;
  for (let k = 0; k < h.length; k++) status[k] = Number.isNaN(h[k]) ? 2 : 1;
  const rein = (k: number) => {
    if (status[k] === 2) { status[k] = 0; queue[ende++] = k; }
  };
  for (let i = 0; i < nx; i++) { rein(i); rein((ny - 1) * nx + i); }
  for (let j = 0; j < ny; j++) { rein(j * nx); rein(j * nx + nx - 1); }
  while (kopf < ende) {
    const k = queue[kopf++];
    const i = k % nx, j = (k - i) / nx;
    if (i > 0) rein(k - 1);
    if (i < nx - 1) rein(k + 1);
    if (j > 0) rein(k - nx);
    if (j < ny - 1) rein(k + nx);
  }
  return status;
}

/** Löcher von außen nach innen mit dem Mittel der bekannten Nachbarn füllen. */
function loecherFuellen(h: Float32Array, status: Uint8Array, nx: number, ny: number): Float32Array {
  const f = Float32Array.from(h);
  const bekannt = new Uint8Array(nx * ny);
  const inQueue = new Uint8Array(nx * ny);
  const queue = new Int32Array(nx * ny);
  let kopf = 0, ende = 0;
  for (let k = 0; k < h.length; k++) bekannt[k] = status[k] === 1 ? 1 : 0;
  const nachbarn = (k: number, fn: (n: number) => void) => {
    const i = k % nx, j = (k - i) / nx;
    for (let dj = -1; dj <= 1; dj++) {
      const jj = j + dj;
      if (jj < 0 || jj >= ny) continue;
      for (let di = -1; di <= 1; di++) {
        const ii = i + di;
        if ((di || dj) && ii >= 0 && ii < nx) fn(jj * nx + ii);
      }
    }
  };
  for (let k = 0; k < h.length; k++) {
    if (status[k] !== 2) continue;
    let rand = false;
    nachbarn(k, (n) => { if (bekannt[n]) rand = true; });
    if (rand) { queue[ende++] = k; inQueue[k] = 1; }
  }
  while (kopf < ende) {
    const k = queue[kopf++];
    let summe = 0, anzahl = 0;
    nachbarn(k, (n) => { if (bekannt[n]) { summe += f[n]; anzahl++; } });
    f[k] = anzahl ? summe / anzahl : NaN;
    bekannt[k] = 1;
    nachbarn(k, (n) => {
      if (status[n] === 2 && !bekannt[n] && !inQueue[n]) { inQueue[n] = 1; queue[ende++] = n; }
    });
  }
  return f;
}

/** 3×3-Median: entfernt einzelne Ausreißer, lässt Stufenkanten aber scharf. */
function median3(f: Float32Array, status: Uint8Array, nx: number, ny: number): Float32Array {
  const out = new Float32Array(nx * ny).fill(NaN);
  const w = new Float64Array(9);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (status[k] === 0) continue;
      let n = 0;
      for (let dj = -1; dj <= 1; dj++) {
        const jj = j + dj;
        if (jj < 0 || jj >= ny) continue;
        for (let di = -1; di <= 1; di++) {
          const ii = i + di;
          if (ii < 0 || ii >= nx) continue;
          const v = f[jj * nx + ii];
          if (status[jj * nx + ii] === 0 || Number.isNaN(v)) continue;
          let m = n++;
          while (m > 0 && w[m - 1] > v) { w[m] = w[m - 1]; m--; }
          w[m] = v;
        }
      }
      out[k] = n % 2 ? w[(n - 1) / 2] : (w[n / 2 - 1] + w[n / 2]) / 2;
    }
  }
  return out;
}
