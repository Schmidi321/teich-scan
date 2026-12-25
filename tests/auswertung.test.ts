import { describe, expect, it } from "vitest";
import { auswerten, zoneVon } from "../src/kern/auswertung";
import { FuellKurve } from "../src/kern/material";
import { ausrichten, objLesen } from "../src/kern/netz";
import { rastern } from "../src/kern/raster";
import { alsObj, testgrube, type TestForm } from "../src/kern/testgrube";
import type { Einstellungen, Ergebnis } from "../src/kern/typen";

const EINST: Einstellungen = {
  randzugabe: 0.5,
  zuschlag: 0,
  schwelle: 0.03,
  bezugKorrektur: 0,
  randpunkte: [],
  glaettung: 0.01,
  wasserspiegel: 0,
  substrat: 0.1,
  nutzung: "natur",
  schlauch: 20,
  preise: { folie: 0, vlies: 0, ufermatte: 0, substrat: 0, pflanze: 0 },
  zonen: [
    { name: "Sumpf", bis: 0.2, farbe: "#0f0" },
    { name: "Flach", bis: 0.5, farbe: "#0ff" },
    { name: "Tief", bis: null, farbe: "#00f" },
  ],
};

function rechne(form: TestForm, e: Partial<Einstellungen> = {}): Ergebnis {
  const { netz } = ausrichten(testgrube(form), "auto", "auto");
  const erg = auswerten(netz, rastern(netz), { ...EINST, ...e });
  if ("fehler" in erg) throw new Error(erg.fehler);
  return erg;
}

const nahe = (ist: number, soll: number, anteil: number) => expect(Math.abs(ist - soll)).toBeLessThanOrEqual(soll * anteil);

describe("OBJ lesen und ausrichten", () => {
  it("liest Vierecke, Schrägstrich-Angaben und negative Indizes", () => {
    const roh = objLesen("v 0 0 0\nv 1 0 0\nv 1 0 1\nv 0 0 1\nvn 0 1 0\nf 1//1 2//1 3//1 4//1\nf -4 -3 -2\n");
    expect(roh.pos.length).toBe(12);
    expect(Array.from(roh.idx)).toEqual([0, 1, 2, 0, 2, 3, 0, 1, 2]);
  });

  it("erkennt y als oben und Zentimeter", () => {
    const roh = testgrube({ art: "kasten", laenge: 4, breite: 2, tiefe: 1, raster: 0.05 });
    for (let i = 0; i < roh.pos.length; i++) roh.pos[i] *= 100;
    const a = ausrichten(roh, "auto", "auto");
    expect(a.oben).toBe("+y");
    expect(a.einheit).toBe("cm");
    nahe(a.ausdehnung[2], 1, 0.01);
  });

  it("OBJ-Export der Testgrube lässt sich wieder lesen", () => {
    const roh = testgrube({ art: "kasten", laenge: 2, breite: 1, tiefe: 0.5, raster: 0.1 });
    const zurueck = objLesen(alsObj(roh));
    expect(zurueck.idx.length).toBe(roh.idx.length);
  });
});

describe("Kasten mit senkrechten Wänden (4 × 2 × 1 m, gerade im Raster)", () => {
  const erg = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1, rauschen: 0.002 });

  it("Folie = Profil + 2 × Randzugabe", () => {
    nahe(erg.folie.laenge, 7, 0.015);
    nahe(erg.folie.breite, 5, 0.015);
  });
  it("Volumen, Tiefe, Umfang, Oberfläche, Faustformel", () => {
    nahe(erg.volumen, 8, 0.025);
    expect(Math.abs(erg.tiefeMax - 1)).toBeLessThan(0.015);
    nahe(erg.umfang, 12, 0.02);
    nahe(erg.oberflaeche, 4 * 2 + 12 * 1, 0.03);
    expect(Math.abs(erg.bezug - 1)).toBeLessThan(0.008);
    nahe(erg.faust.laenge, 7, 0.015);
  });
});

describe("Wasserspiegel unter der Oberkante (NaturaGart: 10 cm)", () => {
  const NG = [
    { name: "Uferrand", bis: 0, farbe: "#d9e7b0" },
    { name: "Sumpfzone", bis: 0.2, farbe: "#a9d18e" },
    { name: "Flachwasserzone", bis: 0.5, farbe: "#7fc3b0" },
    { name: "Seerosenzone", bis: 1.0, farbe: "#6aa6c8" },
    { name: "Tiefzone", bis: null, farbe: "#4a7ea6" },
  ];
  it("Zonengrenzen zählen ab dem Wasserspiegel", () => {
    expect(zoneVon(-0.01, NG, 0.1)).toBe(-1);
    expect(zoneVon(0.05, NG, 0.1)).toBe(0);
    expect(zoneVon(0.25, NG, 0.1)).toBe(1);
    expect(zoneVon(0.35, NG, 0.1)).toBe(2);
    expect(zoneVon(1.05, NG, 0.1)).toBe(3);
    expect(zoneVon(1.15, NG, 0.1)).toBe(4);
  });
  it("Wassermenge nur bis zum Wasserspiegel, Folie unverändert", () => {
    const ohne = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1, rauschen: 0.002 });
    const mit = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1, rauschen: 0.002 }, { wasserspiegel: 0.1, zonen: NG });
    nahe(mit.volumen, 7.2, 0.025);
    expect(mit.folie.laenge).toBeCloseTo(ohne.folie.laenge, 6);
    expect(mit.folie.breite).toBeCloseTo(ohne.folie.breite, 6);
  });
  it("Stufengrube: Uferrand und alle Wasserzonen bekommen Fläche", () => {
    const erg = rechne({ art: "stufen", laenge: 7, breite: 4.5 }, { wasserspiegel: 0.1, zonen: NG });
    for (const z of erg.zonen) expect(z.flaeche).toBeGreaterThan(0.2);
  });
});

describe("Material, Pflanzen, Pumpe, Füllen", () => {
  const kasten = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1, rauschen: 0.002 }, { wasserspiegel: 0.1 });
  const t = kasten.technik;
  it("Wasseroberfläche und Flächen nach Wassertiefe (90 cm Wasser = Seerosenzone)", () => {
    nahe(t.wasserflaeche, 8, 0.04); // senkrechte Wand: Randzellen im 2-cm-Raster
    nahe(t.flaechen.seerosen, 8, 0.04);
    expect(t.flaechen.sumpf + t.flaechen.flach).toBeLessThan(0.3);
  });
  it("Pflanzen nach NaturaGart-Regel: 5 je Meter Ufer in 5-m-Schritten", () => {
    expect(t.pflanzen.sortimentMeter).toBe(15);
    expect(t.pflanzen.gesamt).toBe(75);
    const p = t.pflanzen;
    expect(p.ufer + p.sumpf + p.flach + p.unterwasser).toBe(75);
    expect(p.seerosen).toBe(1);
  });
  it("Pumpe und Fülldauer aus der Wassermenge", () => {
    nahe(t.pumpe, (kasten.volumen * 1000 * 1.5) / 24, 1e-9);
    nahe(t.pumpe, 450, 0.03);
    nahe(t.fuellStunden, 6, 0.03);
    const koi = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1, rauschen: 0.002 }, { wasserspiegel: 0.1, nutzung: "koi" });
    nahe(koi.technik.pumpe, t.pumpe * 5 / 1.5, 1e-9);
  });
  it("Füllkurve: Wasserstand und Menge passen zueinander", () => {
    const k = new FuellKurve(kasten.boden, kasten.zellflaeche);
    const ziel = kasten.bezug - 0.1;
    nahe(k.volumen(ziel), kasten.volumen, 1e-6);
    const halb = k.hoehe(kasten.volumen / 2, ziel);
    nahe(k.volumen(halb), kasten.volumen / 2, 0.001);
    nahe(halb - kasten.boden[0], 0.45, 0.05);
  });
  it("Stufengrube: Substrat auf Sumpf und Flachwasser", () => {
    const erg = rechne({ art: "stufen", laenge: 7, breite: 4.5 }, { wasserspiegel: 0.1, substrat: 0.1 });
    const s = erg.technik.substrat;
    expect(s.flaeche).toBeGreaterThan(3);
    nahe(s.menge, s.flaeche * 0.1, 1e-9);
  });
});

describe("Kasten mit geneigten Wänden (4 × 2 × 1 m, 30° gedreht)", () => {
  const L = 4, B = 2, D = 1, w = 0.1;
  const schraeg = Math.hypot(w, D);
  const erg = rechne({ art: "kasten", laenge: L, breite: B, tiefe: D, wand: w, winkel: 30, rauschen: 0.002 });

  it("Folie = abgewickeltes Profil + 2 × Randzugabe", () => {
    nahe(erg.folie.laenge, L - 2 * w + 2 * schraeg + 1, 0.015);
    nahe(erg.folie.breite, B - 2 * w + 2 * schraeg + 1, 0.015);
  });
  it("Folie liegt in Richtung der Grube", () => {
    const grad = ((erg.folie.winkel * 180) / Math.PI + 360) % 180;
    expect(Math.abs(grad - 30)).toBeLessThanOrEqual(3);
  });
  it("Volumen (Prismatoid), Oberfläche, Umfang", () => {
    const vol = (D / 6) * (L * B + 4 * (L - w) * (B - w) + (L - 2 * w) * (B - 2 * w));
    nahe(erg.volumen, vol, 0.02);
    nahe(erg.oberflaeche, (L - 2 * w) * (B - 2 * w) + schraeg * (2 * L - 2 * w + 2 * B - 2 * w), 0.03);
    nahe(erg.umfang, 2 * (L + B), 0.02);
  });
});

describe("Naturteich mit Stufen und Ufergraben (7 × 4,5 m)", () => {
  // Abgewickelt von Rand bis Tiefzone: Summe der Profilstrecken laut STUFEN_PROFIL.
  const seite = 0.2532 + 0.2 + 0.1077 + 0.5025 + 0.3059 + 0.56 + 0.7071;
  const erg = rechne({ art: "stufen", laenge: 7, breite: 4.5, rauschen: 0.003 });

  // Das 2-cm-Raster rundet jede der 7 Kanten je Seite um einige Millimeter ab: höchstens 10 cm je Seite zu kurz
  // (bei 1-cm-Raster nur noch halb so viel), nie zu lang.
  it("misst die echte Profillänge über Stufen und Ufergraben", () => {
    for (const [ist, soll] of [[erg.profilLaengs.laenge, 4 + 2 * seite], [erg.profilQuer.laenge, 1.5 + 2 * seite]]) {
      expect(soll - ist).toBeGreaterThan(-0.03);
      expect(soll - ist).toBeLessThan(0.2);
    }
  });
  it("Faustformel weicht vom gemessenen Schnitt ab", () => {
    expect(Math.abs(erg.faust.laenge - erg.folie.laenge)).toBeGreaterThan(0.05);
  });
  it("Kapillarsperre bleibt außerhalb, Oberkante = Gelände", () => {
    expect(Math.abs(erg.bezug - 1.2)).toBeLessThan(0.01);
    nahe(erg.tiefeMax, 1.2, 0.02);
    nahe(erg.grube.laenge, 7, 0.02);
  });
  it("Zonen teilen die Fläche auf", () => {
    const summe = erg.zonen.reduce((s, z) => s + z.flaeche, 0) + erg.ueberOberkante;
    nahe(summe, erg.grube.laenge * erg.grube.breite * 0.9, 0.12);
    expect(erg.zonen[2].flaeche).toBeGreaterThan(1);
  });
});

describe("Warnungen", () => {
  it("Loch im Scan wird erkannt, Rechnung bleibt brauchbar", () => {
    const ohne = rechne({ art: "stufen", laenge: 7, breite: 4.5 });
    const mit = rechne({ art: "stufen", laenge: 7, breite: 4.5, loch: { a: 0, b: 0, radius: 0.4 } });
    nahe(mit.loecherFlaeche, Math.PI * 0.16, 0.15);
    expect(mit.hinweise.some((h) => h.includes("fehlen"))).toBe(true);
    nahe(mit.volumen, ohne.volumen, 0.02);
  });
  it("Grube am Scanrand wird gemeldet", () => {
    const erg = rechne({ art: "stufen", laenge: 7, breite: 4.5, abschneiden: 2.5 });
    expect(erg.offenerRand).toBeGreaterThan(1);
    expect(erg.hinweise.some((h) => h.includes("Rand des Scans"))).toBe(true);
  });
  it("angetippte Randpunkte setzen die Oberkante", () => {
    const erg = rechne({ art: "kasten", laenge: 4, breite: 2, tiefe: 1 }, { randpunkte: [{ a: 0, b: 1.8 }], bezugKorrektur: -0.1 });
    expect(erg.bezugQuelle).toBe("randpunkte");
    nahe(erg.volumen, 8 * 0.9, 0.02);
  });
});
