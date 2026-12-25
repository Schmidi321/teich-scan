import type { Profil, Raster } from "./typen";

/** Alles, was ein Schnitt braucht. hf = geglättete Höhe, außerhalb des Scans die Oberkante. */
export interface Feld {
  r: Raster;
  maske: Uint8Array;
  hf: Float32Array;
  bezug: number;
}

export function feldBauen(r: Raster, maske: Uint8Array, bezug: number): Feld {
  const hf = new Float32Array(r.glatt.length);
  for (let k = 0; k < hf.length; k++) hf[k] = Number.isNaN(r.glatt[k]) ? bezug : r.glatt[k];
  return { r, maske, hf, bezug };
}

function hoehe(F: Feld, x: number, y: number): number {
  const { nx, ny, c, x0, y0 } = F.r;
  const fx = Math.min(nx - 1, Math.max(0, (x - x0) / c - 0.5));
  const fy = Math.min(ny - 1, Math.max(0, (y - y0) / c - 0.5));
  const i = Math.min(nx - 2, Math.floor(fx)), j = Math.min(ny - 2, Math.floor(fy));
  if (i < 0 || j < 0) return F.hf[Math.round(fy) * nx + Math.round(fx)];
  const tx = fx - i, ty = fy - j;
  const k = j * nx + i;
  const h = F.hf;
  return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - ty) + (h[k + nx] * (1 - tx) + h[k + nx + 1] * tx) * ty;
}

function innen(F: Feld, x: number, y: number): boolean {
  const { nx, ny, c, x0, y0 } = F.r;
  const i = Math.floor((x - x0) / c), j = Math.floor((y - y0) / c);
  return i >= 0 && j >= 0 && i < nx && j < ny && F.maske[j * nx + i] === 1;
}

/**
 * Douglas-Peucker: wirft Punkte weg, die weniger als eps von der Verbindungslinie abweichen.
 * Scan-Rauschen fällt weg, Stufenkanten und Knicke bleiben. Sonst würde jedes Millimeter-Zittern
 * die abgewickelte Länge aufblähen.
 */
export function vereinfachen(s: number[], h: number[], eps: number): number[] {
  const n = s.length;
  const behalten = new Uint8Array(n);
  behalten[0] = 1;
  behalten[n - 1] = 1;
  const stapel: [number, number][] = [[0, n - 1]];
  while (stapel.length) {
    const [a, b] = stapel.pop()!;
    if (b - a < 2) continue;
    const ds = s[b] - s[a], dh = h[b] - h[a];
    const len = Math.hypot(ds, dh) || 1e-12;
    let best = -1, weit = eps;
    for (let i = a + 1; i < b; i++) {
      const abw = Math.abs(ds * (h[i] - h[a]) - dh * (s[i] - s[a])) / len;
      if (abw > weit) { weit = abw; best = i; }
    }
    if (best >= 0) {
      behalten[best] = 1;
      stapel.push([a, best], [best, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (behalten[i]) out.push(s[i], h[i]);
  return out;
}

/**
 * Abgewickelte Länge auf der Linie (ox, oy) + s·(ux, uy), s von s0 bis s1:
 * vom ersten bis zum letzten Grubenpunkt, nach außen verlängert bis zur Oberkante.
 */
export function profilAufLinie(F: Feld, ox: number, oy: number, ux: number, uy: number, s0: number, s1: number, eps: number): Profil | null {
  const schritt = F.r.c;
  const n = Math.ceil((s1 - s0) / schritt) + 1;
  let erst = -1, letzt = -1;
  for (let k = 0; k < n; k++) {
    const s = s0 + k * schritt;
    if (innen(F, ox + s * ux, oy + s * uy)) {
      if (erst < 0) erst = k;
      letzt = k;
    }
  }
  if (erst < 0) return null;
  // Höhen entlang der Linie, mit gleitendem Median über ±5 cm: Stufenkanten und gleichmäßige Hänge bleiben
  // exakt, Zittern entlang steiler Wände (Linie läuft fast parallel zur Wand) fällt weg.
  // Nur der Bereich, den der Schnitt erreichen kann (Grube plus Weg nach außen plus Medianfenster).
  const halb = Math.max(1, Math.round(0.05 / schritt));
  const rand = Math.round(0.3 / schritt) + 2 * halb + 2;
  const k0 = Math.max(0, erst - rand), k1 = Math.min(n - 1, letzt + rand);
  const roh = new Float64Array(n);
  for (let k = k0; k <= k1; k++) roh[k] = hoehe(F, ox + (s0 + k * schritt) * ux, oy + (s0 + k * schritt) * uy);
  const hz = new Float64Array(n);
  const fenster = new Float64Array(2 * halb + 1);
  for (let k = k0 + halb; k <= k1 - halb; k++) {
    let anzahl = 0;
    for (let m = k - halb; m <= k + halb; m++) {
      const v = roh[m];
      let i = anzahl++;
      while (i > 0 && fenster[i - 1] > v) { fenster[i] = fenster[i - 1]; i--; }
      fenster[i] = v;
    }
    hz[k] = fenster[anzahl >> 1];
  }
  for (let k = k0; k < k0 + halb && k <= k1; k++) hz[k] = roh[k];
  for (let k = Math.max(k0, k1 - halb + 1); k <= k1; k++) hz[k] = roh[k];
  const tiefe = (k: number) => F.bezug - hz[k];
  const maxWeg = Math.round(0.3 / schritt);
  // Kleine Abweichungen des Geländes von der Oberkante (Rauschen, leichte Neigung) zählen nicht als Grube.
  const tol = 0.01;
  // Vom Grubenrand nach außen gehen, bis das Gelände fast die Oberkante erreicht.
  const randpunkt = (k: number, richtung: -1 | 1): { s: number; h: number; k: number } => {
    let m = k;
    let schritte = 0;
    while (m + richtung >= 0 && m + richtung < n && tiefe(m) > tol && schritte < maxWeg) { m += richtung; schritte++; }
    const sm = s0 + m * schritt;
    const dm = tiefe(m);
    if (dm > tol || m === k) return { s: sm, h: F.bezug - dm, k: m };
    const dIn = tiefe(m - richtung);
    const t = dIn - dm !== 0 ? (dIn - tol) / (dIn - dm) : 0;
    return { s: s0 + (m - richtung + richtung * t) * schritt, h: F.bezug - tol, k: m };
  };
  const a = randpunkt(erst, -1);
  const b = randpunkt(letzt, 1);
  const ss: number[] = [a.s];
  const hh: number[] = [a.h];
  for (let k = a.k; k <= b.k; k++) {
    const s = s0 + k * schritt;
    if (s <= a.s || s >= b.s) continue;
    ss.push(s);
    hh.push(hz[k]);
  }
  ss.push(b.s);
  hh.push(b.h);
  const v = vereinfachen(ss, hh, eps);
  // Das letzte Stück senkrecht bis zur Oberkante gehört dazu.
  let laenge = Math.max(0, F.bezug - a.h) + Math.max(0, F.bezug - b.h);
  for (let i = 2; i < v.length; i += 2) laenge += Math.hypot(v[i] - v[i - 2], v[i + 1] - v[i - 1]);
  const punkte = new Float32Array(v.length);
  for (let i = 0; i < v.length; i += 2) { punkte[i] = v[i] - a.s; punkte[i + 1] = v[i + 1]; }
  return {
    laenge,
    von: a.s,
    punkte,
    start: [ox + a.s * ux, oy + a.s * uy],
    ende: [ox + b.s * ux, oy + b.s * uy],
  };
}

function projektion(h: number[], ux: number, uy: number): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < h.length; i += 2) {
    const p = h[i] * ux + h[i + 1] * uy;
    if (p < lo) lo = p;
    if (p > hi) hi = p;
  }
  return [lo, hi];
}

/**
 * Alle parallelen Schnitte in einer Richtung. Die Folie ist ein Stück: jede Bahn beginnt an derselben Kante.
 * Bedarf = vom frühesten Randbeginn bis zum spätesten Ende (Beginn + abgewickelte Länge) aller Schnitte.
 * Bei einer Grube, die gerade in der Folie liegt, ist das genau der längste Schnitt; bei schräg liegender
 * Folie wird es mehr, weil die Ecken weiter auseinanderliegen.
 */
function richtung(F: Feld, huelle: number[], dx: number, dy: number, abstand: number, eps: number) {
  const qx = -dy, qy = dx;
  const [a0, a1] = projektion(huelle, dx, dy);
  const [q0, q1] = projektion(huelle, qx, qy);
  let laengster: Profil | null = null;
  let anfang = Infinity, ende = -Infinity;
  const anzahl = Math.max(1, Math.round((q1 - q0) / abstand));
  for (let k = 0; k <= anzahl; k++) {
    const t = q0 + ((q1 - q0) * k) / anzahl;
    const p = profilAufLinie(F, t * qx, t * qy, dx, dy, a0 - 0.4, a1 + 0.4, eps);
    if (!p) continue;
    if (!laengster || p.laenge > laengster.laenge) laengster = p;
    anfang = Math.min(anfang, p.von);
    ende = Math.max(ende, p.von + p.laenge);
  }
  return { laengster, bedarf: laengster ? ende - anfang : 0, weite: a1 - a0 };
}

export function schnitteFuerWinkel(F: Feld, huelle: number[], winkel: number, abstand: number, eps: number) {
  const ux = Math.cos(winkel), uy = Math.sin(winkel);
  const l = richtung(F, huelle, ux, uy, abstand, eps);
  const q = richtung(F, huelle, -uy, ux, abstand, eps);
  return {
    laengs: l.laengster,
    quer: q.laengster,
    bedarf: [l.bedarf, q.bedarf] as [number, number],
    ausdehnung: [l.weite, q.weite] as [number, number],
  };
}

/**
 * Folie so drehen, dass das Rechteck am kleinsten wird. Erst grob in 5°-Schritten, dann fein um den besten Winkel,
 * zum Schluss mit dichten Schnitten (2,5 cm Abstand).
 */
export function folieAusrichten(F: Feld, huelle: number[], randzugabe: number, zuschlag: number, eps: number) {
  const flaeche = (w: number, abstand: number) => {
    const s = schnitteFuerWinkel(F, huelle, w, abstand, eps);
    const l = s.bedarf[0] * (1 + zuschlag) + 2 * randzugabe;
    const q = s.bedarf[1] * (1 + zuschlag) + 2 * randzugabe;
    return l * q;
  };
  const grad = Math.PI / 180;
  let bester = 0;
  // Grob → fein: (halbe Suchweite, Schritt in Grad, Abstand der Schnitte in m); erst 0–180°, dann um den besten Winkel.
  const stufen: [number, number, number][] = [[90, 10, 0.15], [8, 2, 0.08], [1.5, 0.5, 0.05]];
  for (const [weite, schritt, abstand] of stufen) {
    const mitte = weite === 90 ? 90 : bester;
    let besteFlaeche = Infinity;
    for (let w = mitte - weite; w < mitte + weite + 1e-9; w += schritt) {
      if (weite === 90 && w >= 180) break;
      const f = flaeche(w * grad, abstand);
      if (f < besteFlaeche - 1e-9) { besteFlaeche = f; bester = w; }
    }
  }
  const s = schnitteFuerWinkel(F, huelle, bester * grad, 0.025, eps);
  return { winkel: bester * grad, ...s };
}
