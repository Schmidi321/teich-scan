import { beforeEach, describe, expect, it } from "vitest";
import { einstellungenLaden, VORGABE } from "../src/einstellungen";
import { ausrichten, objLesen } from "../src/kern/netz";
import { alsObj, testgrube } from "../src/kern/testgrube";
import { esc, farbeSicher } from "../src/ui/hilfen";

describe("Farbscan: OBJ mit Punktfarben", () => {
  it("liest „v x y z r g b“ mit Anteilen 0 bis 1", () => {
    const n = objLesen("v 0 0 0 1 0 0\nv 1 0 0 0 0.5 0\nv 0 1 0 0 0 1\nf 1 2 3\n");
    expect(n.farbe).toBeDefined();
    expect([...n.farbe!]).toEqual([255, 0, 0, 0, 128, 0, 0, 0, 255]);
  });
  it("liest Farben auch als 0 bis 255", () => {
    const n = objLesen("v 0 0 0 255 128 0\nv 1 0 0 0 0 0\nv 0 1 0 10 20 30\nf 1 2 3\n");
    expect([...n.farbe!]).toEqual([255, 128, 0, 0, 0, 0, 10, 20, 30]);
  });
  it("ohne Farben bleibt das Netz farblos", () => {
    expect(objLesen("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n").farbe).toBeUndefined();
  });
  it("einzelne farbige Punkte reichen nicht für einen Farbscan", () => {
    expect(objLesen("v 0 0 0 1 1 1\nv 1 0 0\nv 0 1 0\nv 1 1 0\nf 1 2 3\n").farbe).toBeUndefined();
  });
  it("Farbe übersteht Export, Lesen und Ausrichten", () => {
    const g = testgrube({ art: "kasten", laenge: 2, breite: 1, tiefe: 0.5, raster: 0.1, farbig: true });
    const gelesen = objLesen(alsObj(g));
    expect(gelesen.farbe!.length).toBe(g.pos.length);
    expect(Math.abs(gelesen.farbe![0] - g.farbe![0])).toBeLessThanOrEqual(1);
    expect(ausrichten(gelesen, "auto", "auto").netz.farbe).toBe(gelesen.farbe);
  });
});

describe("Einstellungen aus dem Speicher werden geprüft", () => {
  const lager = new Map<string, string>();
  beforeEach(() => {
    lager.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => lager.get(k) ?? null,
      setItem: (k: string, v: string) => void lager.set(k, v),
    };
  });
  const mit = (s: unknown) => {
    lager.set("teich-scan-einstellungen", JSON.stringify(s));
    return einstellungenLaden();
  };

  it("ohne Speicher gelten die Vorgaben", () => {
    expect(einstellungenLaden()).toEqual(VORGABE);
  });
  it("begrenzt Zahlen und verwirft Falsches", () => {
    const e = mit({ randzugabe: 99, zuschlag: "viel", wasserspiegel: -3, schlauch: 0, nutzung: "toString" });
    expect(e.randzugabe).toBe(2);
    expect(e.zuschlag).toBe(VORGABE.zuschlag);
    expect(e.wasserspiegel).toBe(0);
    expect(e.schlauch).toBe(1);
    expect(e.nutzung).toBe("natur");
  });
  it("lässt keine eingeschleusten Farben oder Zonen durch", () => {
    const boese = [{ name: "x", bis: null, farbe: 'red" onmouseover="alert(1)' }];
    expect(mit({ wasserspiegel: 0.1, zonen: boese }).zonen).toEqual(VORGABE.zonen);
    expect(mit({ wasserspiegel: 0.1, zonen: "kaputt" }).zonen).toEqual(VORGABE.zonen);
  });
  it("übernimmt gültige Zonen und Preise", () => {
    const e = mit({ wasserspiegel: 0.1, zonen: [{ name: "Tief", bis: null, farbe: "#112233" }, { name: "Flach", bis: 0.4, farbe: "#aabbcc" }], preise: { folie: 9.5, vlies: -1, unsinn: 5 } });
    expect(e.zonen.map((z) => z.name)).toEqual(["Flach", "Tief"]);
    expect(e.preise).toEqual({ folie: 9.5, vlies: 0, ufermatte: 0, substrat: 0, pflanze: 0 });
  });
});

describe("Text sicher in die Seite setzen", () => {
  it("entschärft HTML", () => {
    expect(esc(`<img src=x onerror="a('b')">`)).toBe("&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;");
  });
  it("lässt nur #rrggbb als Farbe zu", () => {
    expect(farbeSicher("#A1b2C3")).toBe("#A1b2C3");
    expect(farbeSicher("red;background:url(x)")).toBe("#9ca3af");
  });
});
