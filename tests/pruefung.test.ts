import { describe, expect, it } from "vitest";
import { auswerten } from "../src/kern/auswertung";
import { ausrichten } from "../src/kern/netz";
import { rastern } from "../src/kern/raster";
import { testgrube, type TestForm } from "../src/kern/testgrube";
import type { Einstellungen, Ergebnis } from "../src/kern/typen";

const EINST: Einstellungen = {
  randzugabe: 0.5,
  zuschlag: 0,
  schwelle: 0.03,
  bezugKorrektur: 0,
  randpunkte: [],
  glaettung: 0.01,
  wasserspiegel: 0.1,
  substrat: 0.1,
  nutzung: "natur",
  schlauch: 20,
  preise: { folie: 0, vlies: 0, ufermatte: 0, substrat: 0, pflanze: 0 },
  zonen: [
    { name: "Ufer", bis: 0, farbe: "#00ff00" },
    { name: "Tief", bis: null, farbe: "#0000ff" },
  ],
};

/** Grube rechnen. `kippen`: Das ganze Gelände fällt je Meter in a-Richtung um so viel ab (m). */
function rechne(form: TestForm, kippen = 0, e: Partial<Einstellungen> = {}): Ergebnis {
  const roh = testgrube(form);
  if (kippen) for (let i = 0; i < roh.pos.length; i += 3) roh.pos[i + 1] += kippen * roh.pos[i];
  const { netz } = ausrichten(roh, "+y", "m");
  const erg = auswerten(netz, rastern(netz), { ...EINST, ...e });
  if ("fehler" in erg) throw new Error(erg.fehler);
  return erg;
}

describe("Steile Wände", () => {
  it("senkrechte Wände zählen ganz: Umfang × Tiefe", () => {
    const e = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1 });
    // 12 m Umfang × 1 m Tiefe = 12 m² Wand
    expect(e.pruefung.steil.ab60).toBeGreaterThan(12 * 0.85);
    expect(e.pruefung.steil.ab60).toBeLessThan(12 * 1.15);
    expect(e.pruefung.steil.ab45).toBeGreaterThanOrEqual(e.pruefung.steil.ab60);
    expect(e.hinweise.some((h) => h.includes("steiler als 45°"))).toBe(true);
  });
  it("flache Böschung (27°) zählt nicht", () => {
    const e = rechne({ art: "kasten", laenge: 6, breite: 5, tiefe: 1, wand: 2 });
    expect(e.pruefung.steil.ab45).toBeLessThan(0.3);
    expect(e.hinweise.some((h) => h.includes("steiler als 45°"))).toBe(false);
  });
  it("Böschung mit 63° zählt ab 45°, aber kaum ab 60°… und senkrecht ist mehr als schräg", () => {
    const schraeg = rechne({ art: "kasten", laenge: 5, breite: 4, tiefe: 1, wand: 0.5 });
    expect(schraeg.pruefung.steil.ab45).toBeGreaterThan(8);
  });
});

describe("Überlauf", () => {
  it("ebenes Gelände: Das Wasser kann bis zur Oberkante steigen", () => {
    const e = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1, rauschen: 0.002 });
    expect(e.pruefung.ueberlauf).not.toBeNull();
    expect(Math.abs(e.bezug - e.pruefung.ueberlauf!.hoehe)).toBeLessThan(0.015);
    expect(e.hinweise.some((h) => h.includes("läuft über"))).toBe(false);
  });
  it("leicht geneigtes Gelände: Überlauf auf der abfallenden Seite, am Grubenrand", () => {
    // 8 mm Gefälle je Meter: Am Rand der 4 m langen Grube (a = 2 m) liegt das Gelände 1,6 cm tiefer als in der Mitte.
    const e = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1 }, -0.008);
    const ue = e.pruefung.ueberlauf!;
    expect(ue.punkt[0]).toBeGreaterThan(1.9);
    expect(ue.punkt[0]).toBeLessThan(2.25);
    expect(e.bezug - ue.hoehe).toBeGreaterThan(0.008);
    expect(e.bezug - ue.hoehe).toBeLessThan(0.03);
  });
  it("Rand unter dem geplanten Wasserspiegel wird gemeldet", () => {
    const e = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1 }, -0.008, { wasserspiegel: 0 });
    expect(e.hinweise.some((h) => h.includes("läuft über"))).toBe(true);
  });
  it("Wasserspiegel tief genug: kein Hinweis", () => {
    const e = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1 }, -0.008, { wasserspiegel: 0.3 });
    expect(e.hinweise.some((h) => h.includes("läuft über"))).toBe(false);
  });
  it("stark geneigtes Gelände: Die Grube reicht bis an den Scanrand, dann gibt es keine Aussage", () => {
    const e = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1 }, -0.03);
    expect(e.pruefung.ueberlauf).toBeNull();
    expect(e.hinweise.some((h) => h.includes("Rand des Scans"))).toBe(true);
  });
  it("Kapillarsperre der Stufengrube hebt den Überlauf über die Oberkante", () => {
    const e = rechne({ art: "stufen", laenge: 7, breite: 4.5 });
    // Der Wall ist 6 cm hoch.
    expect(e.pruefung.ueberlauf!.hoehe - e.bezug).toBeGreaterThan(0.04);
    expect(e.pruefung.ueberlauf!.hoehe - e.bezug).toBeLessThan(0.075);
  });
});
