import type { Massstab } from "./ansicht/karte";
import type { FarbModus, Modell3d } from "./ansicht/modell3d";
import { einstellungenLaden } from "./einstellungen";
import type { Ausgerichtet, Einheit, Oben, RohNetz } from "./kern/netz";
import type { Ergebnis, Raster } from "./kern/typen";

export type KartenModus = "ansehen" | "messen" | "rand";

/** Alles, was die Oberfläche gerade weiß: Einstellungen, geladener Scan, Ergebnis. */
export const z = {
  einst: einstellungenLaden(),
  oben: "auto" as Oben,
  einheit: "auto" as Einheit,
  roh: null as RohNetz | null,
  dateiname: "",
  /** Nummer im Verlauf, wenn der Scan dort liegt. */
  scanId: null as number | null,
  ausg: null as Ausgerichtet | null,
  raster: null as Raster | null,
  erg: null as Ergebnis | null,
  bild: null as HTMLCanvasElement | null,
  mass: null as Massstab | null,
  modell: null as Modell3d | null,
  kartenModus: "ansehen" as KartenModus,
  marke: null as [number, number] | null,
  messung: [] as [number, number][],
  farbModus: "zonen" as FarbModus,
};

/** Abläufe aus main.ts, die andere Teile der Oberfläche anstoßen. */
export const aktion = {
  /** Scan neu ausrichten und rastern (nach Wechsel von Achse oder Einheit). */
  aufbereiten: async () => {},
  /** Sofort neu rechnen. */
  rechnen: async () => {},
  /** Einstellungen speichern und nach kurzer Pause neu rechnen. */
  spaeterRechnen: () => {},
  /** Karte und Schnitte neu zeichnen. */
  zeichnen: () => {},
  /** 3D-Modell neu einfärben. */
  modellFaerben: () => {},
};
