import type { Raster } from "./typen";

export function median(werte: ArrayLike<number>): number {
  const a = Float64Array.from(werte).sort();
  if (a.length === 0) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function quantil(werte: ArrayLike<number>, q: number): number {
  const a = Float64Array.from(werte).sort();
  if (a.length === 0) return NaN;
  return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))];
}

/** Abstand in Zellen (4er-Nachbarschaft) von den Startzellen aus, nur über erlaubte Zellen. -1 = nicht erreicht. */
function abstand(r: Raster, start: (k: number) => boolean, erlaubt: (k: number) => boolean, max: number): Int32Array {
  const { nx, ny } = r;
  const d = new Int32Array(nx * ny).fill(-1);
  const queue = new Int32Array(nx * ny);
  let kopf = 0, ende = 0;
  for (let k = 0; k < nx * ny; k++) if (start(k)) { d[k] = 0; queue[ende++] = k; }
  while (kopf < ende) {
    const k = queue[kopf++];
    if (d[k] >= max) continue;
    const i = k % nx, j = (k - i) / nx;
    const weiter = (n: number) => {
      if (d[n] < 0 && erlaubt(n)) { d[n] = d[k] + 1; queue[ende++] = n; }
    };
    if (i > 0) weiter(k - 1);
    if (i < nx - 1) weiter(k + 1);
    if (j > 0) weiter(k - nx);
    if (j < ny - 1) weiter(k + nx);
  }
  return d;
}

/** Zelle liegt am Rand des Scans: am Rasterrand oder neben einer nicht erfassten Außenzelle. */
function amScanrand(r: Raster, k: number): boolean {
  const { nx, ny, status } = r;
  const i = k % nx, j = (k - i) / nx;
  if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) return true;
  return status[k - 1] === 0 || status[k + 1] === 0 || status[k - nx] === 0 || status[k + nx] === 0;
}

/**
 * Grube finden: größte zusammenhängende Fläche tiefer als `schwelle` unter der Oberkante.
 * Inseln und eingeschlossene Stellen gehören dazu, die Folie läuft auch dort durch.
 */
export function grubeFinden(r: Raster, bezug: number, schwelle: number): { maske: Uint8Array; anzahl: number } {
  const { nx, ny, glatt, status } = r;
  const n = nx * ny;
  const tief = new Uint8Array(n);
  for (let k = 0; k < n; k++) tief[k] = status[k] !== 0 && bezug - glatt[k] > schwelle ? 1 : 0;
  const teil = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let besterTeil = -1, besteGroesse = 0, nummer = 0;
  for (let s = 0; s < n; s++) {
    if (!tief[s] || teil[s] >= 0) continue;
    let kopf = 0, ende = 0;
    queue[ende++] = s;
    teil[s] = nummer;
    while (kopf < ende) {
      const k = queue[kopf++];
      const i = k % nx, j = (k - i) / nx;
      const weiter = (m: number) => {
        if (tief[m] && teil[m] < 0) { teil[m] = nummer; queue[ende++] = m; }
      };
      if (i > 0) weiter(k - 1);
      if (i < nx - 1) weiter(k + 1);
      if (j > 0) weiter(k - nx);
      if (j < ny - 1) weiter(k + nx);
    }
    if (ende > besteGroesse) { besteGroesse = ende; besterTeil = nummer; }
    nummer++;
  }
  const maske = new Uint8Array(n);
  if (besterTeil < 0) return { maske, anzahl: 0 };
  // Alles, was den Rasterrand nicht erreicht, ohne die Grube zu kreuzen, liegt innen.
  const aussen = abstand(
    r,
    (k) => teil[k] !== besterTeil && (k % nx === 0 || k % nx === nx - 1 || k < nx || k >= n - nx),
    (k) => teil[k] !== besterTeil,
    Infinity,
  );
  let anzahl = 0;
  for (let k = 0; k < n; k++) if (aussen[k] < 0) { maske[k] = 1; anzahl++; }
  return { maske, anzahl };
}

/** Höhen im Ring um die Grube (von `innen` bis `aussen` Meter Abstand). */
export function ringHoehen(r: Raster, maske: Uint8Array, innen: number, aussen: number): number[] {
  const von = Math.max(1, Math.round(innen / r.c));
  const bis = Math.max(von + 1, Math.round(aussen / r.c));
  const d = abstand(r, (k) => maske[k] === 1, (k) => r.status[k] !== 0, bis);
  const werte: number[] = [];
  for (let k = 0; k < d.length; k++) if (d[k] >= von && !maske[k]) werte.push(r.glatt[k]);
  return werte;
}

/**
 * Oberkante automatisch: erst der Median am äußeren Rand des Scans, dann mehrmals der Median im Ring
 * 10–40 cm um die gefundene Grube. So zählt das Gelände direkt am Grubenrand, nicht ein weit entfernter Hang.
 */
export function bezugAuto(r: Raster, schwelle: number): { bezug: number; streuung: number } {
  const ring = Math.max(2, Math.round(0.3 / r.c));
  const d = abstand(r, (k) => r.status[k] !== 0 && amScanrand(r, k), (k) => r.status[k] !== 0, ring);
  const aussen: number[] = [];
  for (let k = 0; k < d.length; k++) if (d[k] >= 0) aussen.push(r.glatt[k]);
  let bezug = median(aussen);
  let werte = aussen;
  for (let runde = 0; runde < 4; runde++) {
    const { maske, anzahl } = grubeFinden(r, bezug, schwelle);
    if (anzahl === 0) break;
    const neu = ringHoehen(r, maske, 0.1, 0.4);
    if (neu.length < 20) break;
    werte = neu;
    const b = median(neu);
    const fertig = Math.abs(b - bezug) < 0.002;
    bezug = b;
    if (fertig) break;
  }
  return { bezug, streuung: quantil(werte, 0.9) - quantil(werte, 0.1) };
}

/** Wie viele Meter des Grubenrands an den Rand des Scans stoßen (dort fehlt das Gelände außen herum). */
export function offenerRand(r: Raster, maske: Uint8Array): number {
  let n = 0;
  for (let k = 0; k < maske.length; k++) if (maske[k] && amScanrand(r, k)) n++;
  return n * r.c;
}

/**
 * Umriss der Grube (Marching Squares auf den Zellmitten) als Strecken.
 * Innen liegt jede Zelle der Maske, Inseln eingeschlossen; so entsteht nur der äußere Rand.
 */
export function kontur(r: Raster, maske: Uint8Array, bezug: number, schwelle: number): Float32Array {
  const { nx, ny, c, x0, y0, glatt, status } = r;
  const wert = (i: number, j: number): number => {
    if (i < 0 || j < 0 || i >= nx || j >= ny) return schwelle - 1;
    const k = j * nx + i;
    if (status[k] === 0) return schwelle - 1;
    const t = bezug - glatt[k];
    return maske[k] ? Math.max(t, schwelle + 1e-4) : Math.min(t, schwelle - 1e-4);
  };
  const out: number[] = [];
  const punkt = (ia: number, ja: number, va: number, ib: number, jb: number, vb: number): [number, number] => {
    const t = (schwelle - va) / (vb - va);
    return [x0 + (ia + 0.5 + t * (ib - ia)) * c, y0 + (ja + 0.5 + t * (jb - ja)) * c];
  };
  for (let j = -1; j < ny; j++) {
    for (let i = -1; i < nx; i++) {
      const v0 = wert(i, j), v1 = wert(i + 1, j), v2 = wert(i + 1, j + 1), v3 = wert(i, j + 1);
      const fall = (v0 > schwelle ? 1 : 0) | (v1 > schwelle ? 2 : 0) | (v2 > schwelle ? 4 : 0) | (v3 > schwelle ? 8 : 0);
      if (fall === 0 || fall === 15) continue;
      const kante = (e: number): [number, number] =>
        e === 0 ? punkt(i, j, v0, i + 1, j, v1)
        : e === 1 ? punkt(i + 1, j, v1, i + 1, j + 1, v2)
        : e === 2 ? punkt(i + 1, j + 1, v2, i, j + 1, v3)
        : punkt(i, j + 1, v3, i, j, v0);
      const paare = FAELLE[fall];
      for (let p = 0; p < paare.length; p += 2) {
        const a = kante(paare[p]), b = kante(paare[p + 1]);
        out.push(a[0], a[1], b[0], b[1]);
      }
    }
  }
  return Float32Array.from(out);
}

/** Kanten 0 unten, 1 rechts, 2 oben, 3 links; Bit 0..3 = Ecke unten links, unten rechts, oben rechts, oben links. */
const FAELLE: number[][] = [
  [], [3, 0], [0, 1], [3, 1], [1, 2], [3, 0, 1, 2], [0, 2], [3, 2],
  [2, 3], [0, 2], [0, 1, 2, 3], [1, 2], [1, 3], [0, 1], [3, 0], [],
];

export function konturLaenge(k: Float32Array): number {
  let s = 0;
  for (let i = 0; i < k.length; i += 4) s += Math.hypot(k[i + 2] - k[i], k[i + 3] - k[i + 1]);
  return s;
}

/** Konvexe Hülle (Andrew) der Konturpunkte, als x, y, x, y, ... gegen den Uhrzeigersinn. */
export function huelle(k: Float32Array): number[] {
  const pts: [number, number][] = [];
  for (let i = 0; i < k.length; i += 2) pts.push([k[i], k[i + 1]]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts.flat();
  const kreuz = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const unten: [number, number][] = [];
  for (const p of pts) {
    while (unten.length >= 2 && kreuz(unten[unten.length - 2], unten[unten.length - 1], p) <= 0) unten.pop();
    unten.push(p);
  }
  const oben: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (oben.length >= 2 && kreuz(oben[oben.length - 2], oben[oben.length - 1], p) <= 0) oben.pop();
    oben.push(p);
  }
  unten.pop();
  oben.pop();
  return unten.concat(oben).flat();
}
