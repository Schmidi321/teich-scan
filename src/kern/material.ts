/**
 * Material, Pflanzen, Pumpe und Füllen – Regeln wie im Teichplaner (blender-3d, src_plaene.js: plPlants, plTech).
 * Alles rechnet mit der Wassertiefe ab dem Wasserspiegel.
 */

/** Umwälzungen je Tag nach Nutzung (Teichplaner PL_NUTZ). */
export const NUTZUNG = {
  natur: { name: "Naturteich", umwaelzung: 1.5 },
  schwimm: { name: "Schwimmteich", umwaelzung: 1.5 },
  fisch: { name: "Fischteich", umwaelzung: 3 },
  koi: { name: "Fische mit Fütterung (Koi)", umwaelzung: 5 },
} as const;
export type Nutzung = keyof typeof NUTZUNG;

/** Wasserstand ↔ Wassermenge aus den sortierten Bodenhöhen der Grube. */
export class FuellKurve {
  private summe: Float64Array;
  constructor(private boden: Float32Array, private zelle: number) {
    this.summe = new Float64Array(boden.length + 1);
    for (let i = 0; i < boden.length; i++) this.summe[i + 1] = this.summe[i] + boden[i];
  }
  /** Zahl der Zellen mit Boden unter `h`. */
  private unter(h: number) {
    let lo = 0, hi = this.boden.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.boden[m] < h) lo = m + 1;
      else hi = m;
    }
    return lo;
  }
  /** Wassermenge in m³ bei Wasserstand `h`. */
  volumen(h: number) {
    const n = this.unter(h);
    return (n * h - this.summe[n]) * this.zelle;
  }
  /** Wasserfläche in m² bei Wasserstand `h`. */
  flaeche(h: number) {
    return this.unter(h) * this.zelle;
  }
  /** Wasserstand, bei dem `v` m³ im Teich sind (höchstens `oben`). */
  hoehe(v: number, oben: number) {
    if (!this.boden.length || v <= 0) return this.boden[0] ?? 0;
    let lo = this.boden[0], hi = oben;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (this.volumen(m) < v) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  }
}

export interface Technik {
  /** Wasseroberfläche in m² (Wassertiefe über 5 mm). */
  wasserflaeche: number;
  /** Flächen nach Wassertiefe: Sumpf bis 20, Flachwasser bis 50, Seerosen bis 100 cm, Tiefzone darunter. */
  flaechen: { sumpf: number; flach: number; seerosen: number; tief: number };
  substrat: { flaeche: number; menge: number };
  pflanzen: { gesamt: number; ufer: number; sumpf: number; flach: number; unterwasser: number; seerosen: number; sortimentMeter: number };
  /** Mindestens nötige Pumpenleistung in l/h. */
  pumpe: number;
  /** Fülldauer mit dem Schlauch in Stunden. */
  fuellStunden: number;
}

/**
 * @param boden sortierte Bodenhöhen der Grubenzellen
 * @param spiegelHoehe Höhe des Wasserspiegels
 */
export function technik(boden: Float32Array, zelle: number, spiegelHoehe: number, umfang: number, volumen: number,
  o: { substrat: number; nutzung: Nutzung; schlauch: number }): Technik {
  const A = { sumpf: 0, flach: 0, seerosen: 0, tief: 0 };
  for (let i = 0; i < boden.length; i++) {
    const w = spiegelHoehe - boden[i];
    if (w <= 0.005) break; // sortiert: alles danach liegt höher
    A[w <= 0.2 ? "sumpf" : w <= 0.5 ? "flach" : w <= 1.0 ? "seerosen" : "tief"] += zelle;
  }
  const wasserflaeche = A.sumpf + A.flach + A.seerosen + A.tief;

  // NaturaGart: 5 Pflanzen je Meter Uferlänge, Sortimente in 5-m-Schritten; verteilt nach Fläche × Dichte.
  const sortimentMeter = Math.max(5, Math.ceil(umfang / 5 - 1e-9) * 5);
  const n = sortimentMeter * 5;
  const roh = { ufer: umfang * 0.3 * 4, sumpf: A.sumpf * 6, flach: A.flach * 4, unterwasser: (A.seerosen + A.tief) * 1 };
  const s = Object.values(roh).reduce((a, b) => a + b, 0) || 1;
  const anz = Object.fromEntries(Object.entries(roh).map(([k, v]) => [k, Math.round((v / s) * n)])) as typeof roh;
  const rest = n - Object.values(anz).reduce((a, b) => a + b, 0);
  const groesste = (Object.keys(anz) as (keyof typeof anz)[]).reduce((a, b) => (anz[b] > anz[a] ? b : a));
  anz[groesste] += rest;
  // Seerosen: höchstens ein Drittel der Wasserfläche, je etwa 3 m².
  const tief = A.seerosen + A.tief;
  const seerosen = tief > 0.5 ? Math.max(1, Math.min(20, Math.round(Math.min(wasserflaeche / 3, tief) / 3))) : 0;

  const substratFlaeche = A.sumpf + A.flach;
  return {
    wasserflaeche,
    flaechen: A,
    substrat: { flaeche: substratFlaeche, menge: substratFlaeche * o.substrat },
    pflanzen: { gesamt: n, ...anz, seerosen, sortimentMeter },
    pumpe: (volumen * 1000 * NUTZUNG[o.nutzung].umwaelzung) / 24,
    fuellStunden: o.schlauch > 0 ? (volumen * 1000) / o.schlauch / 60 : Infinity,
  };
}
