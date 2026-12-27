import { NUTZUNG } from "../kern/material";
import { UEBERLAUF_AUFFAELLIG } from "../kern/pruefung";
import type { Einstellungen, Ergebnis } from "../kern/typen";
import { $, cm, dauer, esc, euro, farbeSicher, ganz, komma } from "./hilfen";

const pumpeRund = (lh: number) => Math.ceil(lh / 50) * 50;

export interface MaterialZeile {
  name: string;
  menge: string;
  notiz: string;
  /** Kosten in Euro, wenn dafür ein Preis eingetragen ist. */
  kosten?: number;
}

/** Zeilen der Materialliste. Kosten nur dort, wo der Nutzer einen Preis eingetragen hat. */
export function materialZeilen(e: Ergebnis, einst: Einstellungen): MaterialZeile[] {
  const t = e.technik, f = e.folie, p = t.pflanzen, n = NUTZUNG[einst.nutzung], pr = einst.preise;
  const matten = Math.ceil(e.ufermatten * 10) / 10;
  const mal = (menge: number, preis: number) => (preis > 0 ? menge * preis : undefined);
  return [
    { name: "Teichfolie", menge: `${komma(f.laenge)} × ${komma(f.breite)} m`, notiz: `${komma(f.flaeche, 1)} m², mit 2 × ${cm(einst.randzugabe)} Rand und ${komma(einst.zuschlag * 100, 1)} % Zuschlag`, kosten: mal(f.flaeche, pr.folie) },
    { name: "Teichvlies", menge: `${komma(e.vlies, 1)} m²`, notiz: "Grubenoberfläche und Randstreifen", kosten: mal(e.vlies, pr.vlies) },
    { name: "Ufermatten", menge: `${komma(matten, 1)} m`, notiz: `Umfang ${komma(e.umfang, 1)} m und Zuschlag`, kosten: mal(matten, pr.ufermatte) },
    { name: "Substrat", menge: `${komma(t.substrat.menge, 2)} m³`, notiz: `${cm(einst.substrat)} auf ${komma(t.substrat.flaeche, 1)} m² Sumpf- und Flachwasserzone`, kosten: mal(t.substrat.menge, pr.substrat) },
    { name: "Teichpflanzen", menge: `${p.gesamt} Stück`, notiz: `Universal-Sortiment für ${p.sortimentMeter} m Uferlänge (5 je Meter)`, kosten: mal(p.gesamt, pr.pflanze) },
    { name: "Seerosen", menge: `${p.seerosen} Stück`, notiz: "zusätzlich, je etwa 3 m² tiefe Wasserfläche" },
    { name: "Teichpumpe", menge: `ab ${ganz(pumpeRund(t.pumpe))} l/h`, notiz: `${n.name}, ${komma(n.umwaelzung, 1)} × am Tag umwälzen` },
    { name: "Wasser", menge: `${komma(e.volumen, 1)} m³`, notiz: `etwa ${dauer(t.fuellStunden)} mit ${einst.schlauch} l/min` },
  ];
}

export const kostenSumme = (zeilen: MaterialZeile[]) => zeilen.reduce((s, z) => s + (z.kosten ?? 0), 0);

/** Materialliste als Text zum Teilen und Kopieren. */
export function materialText(e: Ergebnis, einst: Einstellungen, name: string): string {
  const zeilen = materialZeilen(e, einst);
  const summe = kostenSumme(zeilen);
  return [
    `Teich-Scan: ${name}`,
    ...zeilen.map((z) => `${z.name}: ${z.menge} (${z.notiz})${z.kosten ? `, ${euro(z.kosten)}` : ""}`),
    ...(summe > 0 ? [`Materialkosten mit den eingetragenen Preisen: ${euro(summe)}`] : []),
    `Wasseroberfläche: ${komma(e.technik.wasserflaeche, 1)} m², größte Wassertiefe ${cm(Math.max(0, e.tiefeMax - einst.wasserspiegel))}`,
  ].join("\n");
}

function kachel(titel: string, wert: string, einheit: string, unter: string) {
  return `<div class="zahl"><div class="titel">${esc(titel)}</div><div class="wert">${esc(wert)}${einheit ? `<small>${esc(einheit)}</small>` : ""}</div><div class="unter">${esc(unter)}</div></div>`;
}
/** Kachel „Überlauf“: wie hoch das Wasser steigen kann, gemessen an der Oberkante. */
function ueberlaufKachel(e: Ergebnis) {
  const ue = e.pruefung.ueberlauf;
  if (!ue) return kachel("Überlauf", "–", "", "nicht bestimmbar: Die Grube stößt an den Rand des Scans");
  const unter = e.bezug - ue.hoehe;
  if (unter > UEBERLAUF_AUFFAELLIG) return kachel("Überlauf", String(Math.round(unter * 100)), "cm", "unter der Oberkante läuft das Wasser über · Stelle auf der Karte markiert");
  if (unter < -UEBERLAUF_AUFFAELLIG) return kachel("Überlauf", String(Math.round(-unter * 100)), "cm", "über der Oberkante: Ein Wall rund um die Grube hält das Wasser");
  return kachel("Rand", "eben", "", "ringsum etwa gleich hoch: Das Wasser kann bis zur Oberkante steigen");
}
const gruppe = (titel: string, kacheln: string[], art = "") =>
  `<section class="gruppe">${titel ? `<h2 class="gruppen-titel">${esc(titel)}</h2>` : ""}<div class="kennzahlen ${art}">${kacheln.join("")}</div></section>`;

/** Reiter „Ergebnis“ und „Material“ sowie die Legende der Karte füllen. */
export function ergebnisZeigen(e: Ergebnis, einst: Einstellungen) {
  const f = e.folie, t = e.technik, p = t.pflanzen, n = NUTZUNG[einst.nutzung];
  const liter = Math.round((e.volumen * 1000) / 100) * 100;
  const zeilen = materialZeilen(e, einst);
  const summe = kostenSumme(zeilen);

  const haupt = `<div class="zahl haupt">
    <div class="haupt-text">
      <div class="titel">Deine Teichfolie</div>
      <div class="wert">${esc(komma(f.laenge))} × ${esc(komma(f.breite))}<small>m</small></div>
      <div class="unter">${esc(komma(f.flaeche, 1))} m² Folie · Messunsicherheit etwa ± ${esc(cm(e.unsicherheit))}</div>
      <div class="marken"><span>2 × ${esc(cm(einst.randzugabe))} Rand</span><span>${esc(komma(einst.zuschlag * 100, 1))} % Zuschlag</span><span>Grube ${esc(komma(e.grube.laenge))} × ${esc(komma(e.grube.breite))} m</span></div>
    </div>
    <canvas id="folienplan" class="folienplan" role="img" aria-label="Plan von oben: die Grube in ihrem Stück Folie, ${esc(komma(f.laenge))} mal ${esc(komma(f.breite))} Meter"></canvas>
  </div>`;

  // Zonenbalken: Anteil jeder Tiefenzone an der Grubenfläche.
  const zonenSumme = e.zonen.reduce((sum, zo) => sum + zo.flaeche, 0);
  const zonenKarte = zonenSumme > 0
    ? `<section class="gruppe"><h2 class="gruppen-titel">Tiefenzonen</h2><div class="karte-box zonen-karte">
        <div class="zonen-balken" role="img" aria-label="Anteile der Tiefenzonen an der Grubenfläche">${e.zonen.filter((zo) => zo.flaeche > 0).map((zo) => `<i style="flex:${zo.flaeche.toFixed(3)};background:${farbeSicher(zo.farbe)}"></i>`).join("")}</div>
        <ul class="zonen-liste">${e.zonen.map((zo) => `<li><i style="background:${farbeSicher(zo.farbe)}"></i><span>${esc(zo.name)}</span><b>${esc(komma(zo.flaeche, 1))} m²</b><small>${Math.round((zo.flaeche / zonenSumme) * 100)} %</small></li>`).join("")}</ul>
      </div></section>`
    : "";

  const bestellung = [
    kachel("Teichvlies", komma(e.vlies, 1), "m²", `Grubenoberfläche ${komma(e.oberflaeche, 1)} m² + Randstreifen`),
    kachel("Ufermatten", komma(Math.ceil(e.ufermatten * 10) / 10, 1), "m", `Umfang ${komma(e.umfang, 1)} m + Zuschlag`),
    kachel("Substrat", komma(t.substrat.menge, 2), "m³", `${cm(einst.substrat)} auf ${komma(t.substrat.flaeche, 1)} m² Sumpf und Flachwasser`),
  ];
  if (summe > 0) bestellung.push(kachel("Materialkosten", ganz(summe), "€", "mit deinen eingetragenen Preisen"));

  $("kennzahlen").innerHTML = [
    `<section class="gruppe"><div class="kennzahlen">${haupt}</div></section>`,
    gruppe("Der Teich", [
      kachel("Wassermenge", komma(e.volumen, 1), "m³", `etwa ${liter.toLocaleString("de-DE")} Liter bis zum Wasserspiegel`),
      kachel("Wasseroberfläche", komma(t.wasserflaeche, 1), "m²", `Wasserspiegel ${cm(einst.wasserspiegel)} unter der Oberkante`),
      kachel("Größte Wassertiefe", String(Math.round(Math.max(0, e.tiefeMax - einst.wasserspiegel) * 100)), "cm", `Grube ${cm(e.tiefeMax)} unter der Oberkante`),
      kachel("Grube von oben", `${komma(e.grube.laenge, 1)} × ${komma(e.grube.breite, 1)}`, "m", "Länge × Breite in Folienrichtung"),
    ]),
    zonenKarte,
    gruppe("Für die Bestellung", bestellung, bestellung.length % 2 ? "ungerade" : ""),
    gruppe("Pflanzen und Technik", [
      kachel("Teichpflanzen", String(p.gesamt), "Stück", `Ufer ${p.ufer} · Sumpf ${p.sumpf} · Flachwasser ${p.flach} · Unterwasser ${p.unterwasser}`),
      kachel("Seerosen", String(p.seerosen), "Stück", `zusätzlich · ${komma(t.flaechen.seerosen + t.flaechen.tief, 1)} m² ab 50 cm Wassertiefe`),
      kachel("Teichpumpe", ganz(pumpeRund(t.pumpe)), "l/h", `mindestens · ${n.name}, ${komma(n.umwaelzung, 1)} × am Tag umwälzen`),
      kachel("Füllen dauert", dauer(t.fuellStunden), "", `mit dem Schlauch, ${einst.schlauch} l/min`),
    ]),
    gruppe("Geprüft", [
      ueberlaufKachel(e),
      kachel("Steile Wände", komma(e.pruefung.steil.ab45, 1), "m²", `steiler als 45°, davon ${komma(e.pruefung.steil.ab60, 1)} m² steiler als 60°`),
    ]),
    gruppe("Zum Vergleich", [
      kachel("Faustformel", `${komma(e.faust.laenge)} × ${komma(e.faust.breite)} m`, "", "Länge + 2 × Tiefe + 2 × Rand"),
      kachel("Oberkante", e.bezugQuelle === "auto" ? "automatisch" : `${einst.randpunkte.length} Randpunkt${einst.randpunkte.length === 1 ? "" : "e"}`, "",
        `Gelände am Rand: ${cm(e.randStreuung)} Höhenunterschied${einst.bezugKorrektur ? ` · verschoben um ${cm(einst.bezugKorrektur)}` : ""}`),
    ], "leise"),
  ].join("");

  $("hinweise").innerHTML = e.hinweise.map((h) => `<div class="hinweis">${esc(h)}</div>`).join("");

  $("materialliste").innerHTML =
    zeilen
      .map((z) => `<li><span class="name">${esc(z.name)}</span><span class="menge">${esc(z.menge)}</span><span class="notiz">${esc(z.notiz)}</span><span class="preis">${z.kosten ? esc(euro(z.kosten)) : ""}</span></li>`)
      .join("") +
    (summe > 0 ? `<li class="summe"><span class="name">Materialkosten</span><span class="menge">${esc(euro(summe))}</span><span class="notiz">mit deinen eingetragenen Preisen, ohne Pumpe und Seerosen</span><span class="preis"></span></li>` : "");
  $("material-fuss").textContent =
    "Mengen ohne Verschnitt. Pflanzen und Pumpe nach den NaturaGart-Regeln aus dem Teichplaner." +
    (summe > 0 ? "" : " Preise kannst du in den Optionen eintragen, dann stehen hier die Kosten.");

  const flaechen = e.zonen.map((zo) => `<span><i style="background:${farbeSicher(zo.farbe)}"></i>${esc(zo.name)} ${esc(komma(zo.flaeche, 1))} m²</span>`);
  if (e.ueberOberkante > 0.05) flaechen.push(`<span><i style="background:#b0a896"></i>über der Oberkante ${esc(komma(e.ueberOberkante, 1))} m²</span>`);
  if (e.loecherFlaeche > 0) flaechen.push(`<span><i style="background:#dc2626"></i>nicht erfasst ${esc(komma(e.loecherFlaeche, 2))} m²</span>`);
  flaechen.push(`<span><i style="background:transparent;border:2px dashed #64748b"></i>Lage der Folie</span>`);
  if (e.pruefung.ueberlauf && e.bezug - e.pruefung.ueberlauf.hoehe > UEBERLAUF_AUFFAELLIG) flaechen.push(`<span><i style="background:#b45309;border-radius:50%"></i>Überlauf</span>`);
  $("legende").innerHTML = flaechen.join("");
}
