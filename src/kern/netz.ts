import type { Netz } from "./typen";

/** Netz so, wie es aus der Datei kommt: Achsen und Einheit noch unbekannt. */
export interface RohNetz {
  pos: Float32Array;
  idx: Uint32Array;
  /** Farbe je Punkt (r, g, b, 0 bis 255), wenn der Scan in Farbe aufgenommen wurde. */
  farbe?: Uint8Array;
}

/** Mehr Punkte verarbeitet das Werkzeug nicht (Schutz vor übergroßen oder kaputten Dateien). */
export const MAX_PUNKTE = 6_000_000;

export type Oben = "auto" | "+y" | "-y" | "+z" | "-z";
export type Einheit = "auto" | "m" | "cm" | "mm";

/** OBJ lesen: Punkte (v, auch mit Farbe „v x y z r g b“) und Flächen (f). Vielecke werden als Fächer in Dreiecke zerlegt. */
export function objLesen(text: string): RohNetz {
  const pos: number[] = [];
  const farbe: number[] = [];
  let farbig = 0, farbMax = 0;
  const idx: number[] = [];
  const flaeche: number[] = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    let e = text.indexOf("\n", i);
    if (e < 0) e = n;
    const c0 = text.charCodeAt(i);
    const c1 = text.charCodeAt(i + 1);
    const trenner = c1 === 32 || c1 === 9;
    if (c0 === 118 && trenner) {
      const t = text.slice(i + 2, e).trim().split(/\s+/);
      if (pos.length >= MAX_PUNKTE * 3) throw new Error("Der Scan hat mehr als 6 Millionen Punkte. Bitte in der Scanner-App mit geringerer Auflösung exportieren.");
      pos.push(Number(t[0]), Number(t[1]), Number(t[2]));
      const r = Number(t[3]), g = Number(t[4]), b = Number(t[5]);
      if (t.length >= 6 && Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        farbe.push(r, g, b);
        farbig++;
        farbMax = Math.max(farbMax, r, g, b);
      } else {
        farbe.push(-1, -1, -1);
      }
    } else if (c0 === 102 && trenner) {
      const t = text.slice(i + 2, e).trim().split(/\s+/);
      const anzahl = pos.length / 3;
      flaeche.length = 0;
      for (const tok of t) {
        const k = parseInt(tok, 10);
        if (!Number.isFinite(k) || k === 0) continue;
        const v = k < 0 ? anzahl + k : k - 1;
        if (v < 0 || v >= anzahl) continue;
        flaeche.push(v);
      }
      for (let k = 1; k + 1 < flaeche.length; k++) idx.push(flaeche[0], flaeche[k], flaeche[k + 1]);
    }
    i = e + 1;
  }
  for (let k = 0; k < pos.length; k++) if (!Number.isFinite(pos[k])) pos[k] = 0;
  const netz: RohNetz = { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
  // Farbe nur übernehmen, wenn die meisten Punkte eine haben. Werte bis 1 sind Anteile, größere schon 0 bis 255.
  if (farbig > 0 && farbig >= (pos.length / 3) * 0.5) {
    const f = farbMax > 1.001 ? 1 : 255;
    const u = new Uint8Array(farbe.length);
    for (let k = 0; k < farbe.length; k++) u[k] = farbe[k] < 0 ? 128 : Math.max(0, Math.min(255, Math.round(farbe[k] * f)));
    netz.farbe = u;
  }
  return netz;
}

/**
 * Welche Achse zeigt nach oben? Der Boden um die Grube und der Grubenboden sind die größten Flächen,
 * deren Normalen zeigen nach oben. Gezählt wird die Fläche flacher Dreiecke je Achsrichtung.
 */
export function obenSchaetzen(roh: RohNetz): Exclude<Oben, "auto"> {
  const p = roh.pos;
  const ix = roh.idx;
  const summe = { "+y": 0, "-y": 0, "+z": 0, "-z": 0 };
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len === 0) continue;
    if (Math.abs(ny) > 0.85 * len) summe[ny > 0 ? "+y" : "-y"] += len;
    else if (Math.abs(nz) > 0.85 * len) summe[nz > 0 ? "+z" : "-z"] += len;
  }
  let best: Exclude<Oben, "auto"> = "+y";
  for (const k of Object.keys(summe) as (keyof typeof summe)[]) if (summe[k] > summe[best]) best = k;
  return best;
}

export interface Ausgerichtet {
  netz: Netz;
  oben: Exclude<Oben, "auto">;
  einheit: Exclude<Einheit, "auto">;
  /** Ausdehnung in m: Breite, Tiefe (waagerecht), Höhe. */
  ausdehnung: [number, number, number];
}

const FAKTOR = { m: 1, cm: 0.01, mm: 0.001 } as const;

/**
 * Bringt das Netz in das eigene Koordinatensystem (a, b waagerecht, h oben, Meter, Mitte bei 0).
 * Jede Umrechnung ist eine Drehung, damit die Draufsicht nicht gespiegelt wird.
 */
export function ausrichten(roh: RohNetz, oben: Oben, einheit: Einheit): Ausgerichtet {
  const o = oben === "auto" ? obenSchaetzen(roh) : oben;
  const n = roh.pos.length / 3;
  const s = roh.pos;
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i += 3) {
    const x = s[i], y = s[i + 1], z = s[i + 2];
    if (o === "+y") { p[i] = x; p[i + 1] = -z; p[i + 2] = y; }
    else if (o === "-y") { p[i] = x; p[i + 1] = z; p[i + 2] = -y; }
    else if (o === "+z") { p[i] = x; p[i + 1] = y; p[i + 2] = z; }
    else { p[i] = x; p[i + 1] = -y; p[i + 2] = -z; }
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n * 3; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = p[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  if (n === 0) for (let k = 0; k < 3; k++) { min[k] = 0; max[k] = 0; }
  const weite = Math.max(max[0] - min[0], max[1] - min[1]);
  // Eine Gartengrube ist 1 bis 40 m groß. Größere Zahlen heißen: die Datei ist in cm oder mm.
  const e = einheit === "auto" ? (weite > 4000 ? "mm" : weite > 40 ? "cm" : "m") : einheit;
  const f = FAKTOR[e];
  const ma = (min[0] + max[0]) / 2, mb = (min[1] + max[1]) / 2;
  for (let i = 0; i < n * 3; i += 3) {
    p[i] = (p[i] - ma) * f;
    p[i + 1] = (p[i + 1] - mb) * f;
    p[i + 2] = (p[i + 2] - min[2]) * f;
  }
  return {
    netz: { pos: p, idx: roh.idx, farbe: roh.farbe },
    oben: o,
    einheit: e,
    ausdehnung: [(max[0] - min[0]) * f, (max[1] - min[1]) * f, (max[2] - min[2]) * f],
  };
}
