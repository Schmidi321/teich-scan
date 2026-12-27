import type { Nutzung, Technik } from "./material";
import type { Pruefung } from "./pruefung";
/** Dreiecksnetz in Metern. pos = (a, b, h) je Punkt: a/b waagerecht, h nach oben. */
export interface Netz {
  pos: Float32Array;
  idx: Uint32Array;
  /** Farbe je Punkt (r, g, b, 0 bis 255) aus einem Farbscan. */
  farbe?: Uint8Array;
}

/** Draufsicht-Raster der Oberfläche. Zelle (i, j) hat ihre Mitte bei x0 + (i + 0.5) c, y0 + (j + 0.5) c. */
export interface Raster {
  x0: number;
  y0: number;
  c: number;
  nx: number;
  ny: number;
  /** Höchster Netzpunkt je Zelle, NaN = nicht erfasst. */
  h: Float32Array;
  /** Löcher geschätzt, Ausreißer per Median entfernt. NaN = außerhalb des Scans. */
  glatt: Float32Array;
  /** 0 = außerhalb des Scans, 1 = erfasst, 2 = Loch im Scan (Höhe geschätzt). */
  status: Uint8Array;
}

/** Tiefenzone von der vorigen Grenze bis `bis` (Meter unter Oberkante); bis = null heißt "bis ganz unten". */
export interface Zone {
  name: string;
  bis: number | null;
  farbe: string;
}

export interface Einstellungen {
  /** Randzugabe je Seite in m. */
  randzugabe: number;
  /** Sicherheitszuschlag auf die Profillängen, z. B. 0.02 = 2 %. */
  zuschlag: number;
  /** Ab dieser Tiefe (m) zählt eine Stelle zur Grube. */
  schwelle: number;
  /** Verschiebt die Oberkante (m, + = höher). */
  bezugKorrektur: number;
  /** Angetippte Randpunkte (Draufsicht-Koordinaten). Leer = Oberkante automatisch. */
  randpunkte: { a: number; b: number }[];
  /** Kleinere Unebenheiten (m) im Profil zählen nicht als Folienlänge. */
  glaettung: number;
  /** Wasserspiegel so viel (m) unter der Oberkante. Zonen und Wassermenge zählen ab dem Wasserspiegel. */
  wasserspiegel: number;
  /** Substratschicht (m) in Sumpf- und Flachwasserzone. */
  substrat: number;
  nutzung: Nutzung;
  /** Schlauch beim Füllen in l/min. */
  schlauch: number;
  /** Eigene Preise in Euro. 0 = nicht eingetragen. */
  preise: Preise;
  zonen: Zone[];
}

export interface Preise {
  /** je m² */
  folie: number;
  /** je m² */
  vlies: number;
  /** je laufendem Meter */
  ufermatte: number;
  /** je m³ */
  substrat: number;
  /** je Stück */
  pflanze: number;
}

export interface Profil {
  laenge: number;
  /** Wo der Schnitt auf seiner Linie am Rand beginnt (m, Lage entlang der Folienrichtung). */
  von: number;
  /** Abwicklung als (s, h)-Paare, s = Weg entlang der Linie in m. */
  punkte: Float32Array;
  start: [number, number];
  ende: [number, number];
}

export interface Ergebnis {
  bezug: number;
  bezugQuelle: "auto" | "randpunkte";
  randStreuung: number;
  folie: { laenge: number; breite: number; flaeche: number; winkel: number };
  profilLaengs: Profil;
  profilQuer: Profil;
  faust: { laenge: number; breite: number };
  grube: { laenge: number; breite: number };
  /** Umschließendes Rechteck der Grube in Folienrichtung (Draufsicht). */
  rechteck: { mitte: [number, number]; winkel: number; laenge: number; breite: number };
  umfang: number;
  oberflaeche: number;
  vlies: number;
  ufermatten: number;
  volumen: number;
  tiefeMax: number;
  tiefePunkt: [number, number];
  zonen: { name: string; farbe: string; flaeche: number }[];
  ueberOberkante: number;
  loecherFlaeche: number;
  offenerRand: number;
  unsicherheit: number;
  hinweise: string[];
  technik: Technik;
  /** Steile Wände und Höhenunterschied am Rand. */
  pruefung: Pruefung;
  /** Bodenhöhen aller Grubenzellen, aufsteigend sortiert (für das Füllen). */
  boden: Float32Array;
  zellflaeche: number;
  /** 1 = Zelle gehört zur Grube (mit Inseln). */
  maske: Uint8Array;
  /** Umriss als Strecken x1, y1, x2, y2, ... */
  kontur: Float32Array;
}
