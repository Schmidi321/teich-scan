import type { RohNetz } from "./netz";

/**
 * Künstliche Grube zum Prüfen der Rechnung, ausgegeben wie ein iPhone-Scan (y nach oben, Meter).
 * "kasten" hat senkrechte Wände und genau bekannte Maße; "stufen" ist ein Naturteich-Profil
 * mit Kapillarsperre, Ufergraben, Sumpfzone, Flachwasser und Tiefzone.
 */
export interface TestForm {
  art: "kasten" | "stufen";
  laenge: number;
  breite: number;
  /** Nur Kasten. */
  tiefe?: number;
  /** Nur Kasten: waagerechte Breite der Wand in m (0 = senkrecht). */
  wand?: number;
  /** Drehung der Grube in der Draufsicht (Grad). */
  winkel?: number;
  /** Messrauschen in m (Standardabweichung). */
  rauschen?: number;
  raster?: number;
  /** Gelände um die Grube (m). */
  rand?: number;
  /** Nicht erfasste Stelle im Scan. */
  loch?: { a: number; b: number; radius: number };
  /** Scan endet bei a > abschneiden. */
  abschneiden?: number;
  /** Punkte einfärben wie bei einem Farbscan: Rasen am Rand, Erde in der Grube. */
  farbig?: boolean;
}

/** Profil "stufen": Weg s ab dem Rand nach innen (m) → Höhe (m, 0 = Oberkante). */
export const STUFEN_PROFIL: [number, number][] = [
  [-0.16, 0], [-0.13, 0.06], [-0.07, 0.06], [-0.04, 0], // Kapillarsperre
  [0, 0], [0.04, -0.25], [0.24, -0.25], [0.28, -0.15], // Ufergraben
  [0.78, -0.2], [0.84, -0.5], // Sumpfzone
  [1.4, -0.5], [1.5, -1.2], // Flachwasser, dann Tiefzone
];

function profilHoehe(s: number): number {
  const t = STUFEN_PROFIL;
  if (s <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (s <= t[i][0]) {
      const [s0, h0] = t[i - 1], [s1, h1] = t[i];
      return h0 + ((s - s0) / (s1 - s0)) * (h1 - h0);
    }
  }
  return t[t.length - 1][1];
}

function zufall(saat: number) {
  let a = saat >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function testgrube(f: TestForm): RohNetz {
  const hx = f.laenge / 2, hy = f.breite / 2;
  const w = ((f.winkel ?? 0) * Math.PI) / 180;
  const cw = Math.cos(w), sw = Math.sin(w);
  const rr = f.art === "stufen" ? Math.min(hx, hy) * 0.6 : 0;
  const rand = f.rand ?? 1;
  const d = f.raster ?? 0.02;
  const ex = Math.abs(hx * cw) + Math.abs(hy * sw) + rand;
  const ey = Math.abs(hx * sw) + Math.abs(hy * cw) + rand;
  const nx = Math.round((2 * ex) / d) + 1;
  const ny = Math.round((2 * ey) / d) + 1;
  const z = zufall(42);
  const rausch = () => ((z() + z() + z() - 1.5) / 0.5) * (f.rauschen ?? 0);

  const pos = new Float32Array(nx * ny * 3);
  const farbe = f.farbig ? new Uint8Array(nx * ny * 3) : undefined;
  const zf = zufall(7);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = -ex + i * d, b = -ey + j * d;
      const qx = a * cw + b * sw, qy = -a * sw + b * cw;
      const dx = Math.abs(qx) - (hx - rr), dy = Math.abs(qy) - (hy - rr);
      const sd = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - rr;
      const s = -sd;
      const D = f.tiefe ?? 1, wd = f.wand ?? 0;
      const h = f.art === "stufen" ? profilHoehe(s) : s <= 0 ? 0 : s >= wd ? -D : (-D * s) / wd;
      const k = (j * nx + i) * 3;
      pos[k] = a;
      pos[k + 1] = h + rausch();
      pos[k + 2] = -b;
      if (farbe) {
        // Rasen außen, frische Erde an den Wänden, heller Lehm am Boden, dazu etwas Körnung.
        const tief = Math.min(1, Math.max(0, -h / 1.2));
        const gras = s < -0.05;
        const korn = (zf() - 0.5) * 26;
        const c = gras ? [96, 132, 62] : [150 - 38 * tief, 112 - 30 * tief, 76 - 22 * tief];
        for (let q = 0; q < 3; q++) farbe[k + q] = Math.max(0, Math.min(255, Math.round(c[q] + korn)));
      }
    }
  }
  const idx: number[] = [];
  const weg = (...ks: number[]) => {
    let a = 0, b = 0;
    for (const k of ks) { a += pos[k * 3]; b -= pos[k * 3 + 2]; }
    a /= ks.length; b /= ks.length;
    if (f.abschneiden !== undefined && a > f.abschneiden) return true;
    return !!f.loch && Math.hypot(a - f.loch.a, b - f.loch.b) < f.loch.radius;
  };
  for (let j = 0; j + 1 < ny; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const k = j * nx + i;
      if (!weg(k, k + 1, k + nx + 1)) idx.push(k, k + 1, k + nx + 1);
      if (!weg(k, k + nx + 1, k + nx)) idx.push(k, k + nx + 1, k + nx);
    }
  }
  return { pos, idx: Uint32Array.from(idx), farbe };
}

/** Testgrube als OBJ-Text (zum Ausprobieren des Datei-Uploads). */
export function alsObj(n: RohNetz): string {
  const zeilen: string[] = [];
  const c = n.farbe;
  for (let i = 0; i < n.pos.length; i += 3) {
    const farbe = c ? ` ${(c[i] / 255).toFixed(3)} ${(c[i + 1] / 255).toFixed(3)} ${(c[i + 2] / 255).toFixed(3)}` : "";
    zeilen.push(`v ${n.pos[i].toFixed(4)} ${n.pos[i + 1].toFixed(4)} ${n.pos[i + 2].toFixed(4)}${farbe}`);
  }
  for (let i = 0; i < n.idx.length; i += 3) zeilen.push(`f ${n.idx[i] + 1} ${n.idx[i + 1] + 1} ${n.idx[i + 2] + 1}`);
  return zeilen.join("\n");
}
