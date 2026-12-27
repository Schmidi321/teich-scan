import { grundbild, karteZeichnen, FARBE_LAENGS, FARBE_QUER } from "./ansicht/karte";
import { Modell3d, type FarbModus } from "./ansicht/modell3d";
import { profilZeichnen } from "./ansicht/profilbild";
import { appBrueckeEinrichten, inDerApp, teilen, teilenMoeglich } from "./app-bruecke";
import { einstellungenSpeichern } from "./einstellungen";
import { auswerten } from "./kern/auswertung";
import { FuellKurve } from "./kern/material";
import { ausrichten, objLesen, type RohNetz } from "./kern/netz";
import { rastern } from "./kern/raster";
import { alsObj, testgrube } from "./kern/testgrube";
import { dateiLesen } from "./laden";
import { einfuehrungEinrichten } from "./ui/einfuehrung";
import { ergebnisZeigen, materialText } from "./ui/ergebnis";
import { folienplanZeichnen } from "./ui/folienplan";
import { formularEinrichten } from "./ui/formular";
import { hilfeEinrichten } from "./ui/hilfe";
import { $, beiFarbwechsel, dauer, ganz, istDunkel, komma, kurzWarten } from "./ui/hilfen";
import { kartenHilfeZeigen, kartenWerkzeugEinrichten } from "./ui/karten-werkzeug";
import { beiReiterWechsel, meldung, reiterAktuell, reiterEinrichten, reiterZeigen } from "./ui/reiter";
import { verlaufEinrichten, verlaufZeigen } from "./ui/verlauf-liste";
import { scanKurz, scanLaden, scanSichern } from "./verlauf";
import { aktion, z } from "./zustand";

function status(text: string, fehler = false) {
  const s = $("status");
  s.textContent = text;
  s.classList.toggle("fehler", fehler);
  // Fehler auch zeigen, wenn gerade ein anderer Reiter offen ist.
  if (fehler && reiterAktuell() !== "scan") meldung(text);
}

// ---------- Vom Scan zum Ergebnis ----------

/** Neuen Scan übernehmen. `sichern`: in „Letzte Scans“ ablegen (nicht für Beispiel und schon gespeicherte Scans). */
async function netzUebernehmen(n: RohNetz, name: string, sichern: boolean, id: number | null = null) {
  z.roh = n;
  z.dateiname = name;
  z.scanId = id;
  z.einst.randpunkte = [];
  z.marke = null;
  z.messung = [];
  z.farbModus = n.farbe ? "foto" : "zonen";
  if (sichern) {
    try {
      z.scanId = await scanSichern(n, name);
    } catch {
      /* Verlauf ist nur eine Bequemlichkeit */
    }
  }
  if (await aufbereiten()) {
    reiterZeigen("ergebnis");
    planAufziehen();
  }
  void verlaufZeigen();
}

/** Scan ausrichten und rastern. Gibt true zurück, wenn am Ende ein Ergebnis steht. */
async function aufbereiten(): Promise<boolean> {
  if (!z.roh) return false;
  status("Scan wird aufbereitet …");
  await kurzWarten();
  try {
    z.ausg = ausrichten(z.roh, z.oben, z.einheit);
    z.raster = rastern(z.ausg.netz);
  } catch (err) {
    status(`Der Scan ließ sich nicht verarbeiten: ${(err as Error).message}`, true);
    return false;
  }
  z.modell ??= new Modell3d($("modell"));
  z.modell.laufen(reiterAktuell() === "3d");
  z.modell.setzen(z.ausg.netz);
  farbModusZeigen();
  const [w, d, h] = z.ausg.ausdehnung;
  $("erkannt").textContent =
    `${z.dateiname} · oben = ${z.ausg.oben.toUpperCase()} · Einheit ${{ m: "Meter", cm: "Zentimeter", mm: "Millimeter" }[z.ausg.einheit]}` +
    ` · ${komma(w, 1)} × ${komma(d, 1)} m, ${komma(h, 1)} m hoch · ${(z.ausg.netz.idx.length / 3).toLocaleString("de-DE")} Dreiecke · Raster ${Math.round(z.raster.c * 1000) / 10} cm` +
    (z.ausg.netz.farbe ? " · in Farbe" : "");
  return rechnen();
}

async function rechnen(): Promise<boolean> {
  if (!z.ausg || !z.raster) return false;
  status("Rechne …");
  await kurzWarten();
  const e = auswerten(z.ausg.netz, z.raster, z.einst);
  if ("fehler" in e) {
    z.erg = null;
    status(e.fehler, true);
    reiterZeigen(reiterAktuell(), false);
    return false;
  }
  const neu = !z.erg;
  z.erg = e;
  status("");
  z.bild = grundbild(z.raster, e, z.einst);
  grubenBild = grundbild(z.raster, e, z.einst, true);
  darstellen();
  if (neu) reiterZeigen(reiterAktuell(), false);
  if (z.scanId !== null) {
    scanKurz(z.scanId, `Folie ${komma(e.folie.laenge)} × ${komma(e.folie.breite)} m · ${komma(e.volumen, 1)} m³`).then(verlaufZeigen, () => {});
  }
  return true;
}

function darstellen() {
  if (!z.erg || !z.raster) return;
  fuellStopp();
  ergebnisZeigen(z.erg, z.einst);
  planZeichnen();
  $("randweg").hidden = z.einst.randpunkte.length === 0;
  zeichnen();
  kartenHilfeZeigen();
  modellFaerben();
}

// ---------- Folienplan oben im Ergebnis ----------

let grubenBild: HTMLCanvasElement | null = null;
let planLauf = 0;

function planZeichnen(anteil = 1) {
  const plan = document.getElementById("folienplan") as HTMLCanvasElement | null;
  if (plan && z.erg && z.raster && grubenBild) folienplanZeichnen(plan, z.erg, z.einst, z.raster, grubenBild, anteil);
}

/** Bei einem neuen Scan zieht sich die Folie einmal um die Grube auf. */
function planAufziehen() {
  const id = ++planLauf;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return planZeichnen();
  const t0 = performance.now();
  const schritt = () => {
    if (id !== planLauf) return;
    const a = Math.min(1, (performance.now() - t0) / 900);
    // Schnell los, weich ankommen.
    planZeichnen(1 - Math.pow(2, -9 * a) * (1 - a));
    if (a < 1) setTimeout(schritt, 16);
  };
  schritt();
}

function zeichnen() {
  if (!z.erg || !z.raster || !z.bild) return;
  const karte = $<HTMLCanvasElement>("karte");
  // Versteckt hat die Karte keine Breite: dann beim Öffnen des Reiters zeichnen.
  if (!karte.clientWidth) return;
  const e = z.erg, einst = z.einst, dunkel = istDunkel();
  z.mass = karteZeichnen(karte, z.raster, e, einst, z.bild, { marke: z.marke, messung: z.messung });
  $("profil-laengs-text").textContent = profilZeichnen($<HTMLCanvasElement>("profil-laengs"), e.profilLaengs, e.bezug, einst.zonen, einst.wasserspiegel, FARBE_LAENGS, dunkel);
  $("profil-quer-text").textContent = profilZeichnen($<HTMLCanvasElement>("profil-quer"), e.profilQuer, e.bezug, einst.zonen, einst.wasserspiegel, FARBE_QUER, dunkel);
}

function modellFaerben() {
  if (!z.erg || !z.raster || !z.modell) return;
  z.modell.farbModus(z.farbModus);
  z.modell.faerben(z.raster, z.erg, z.einst.zonen, z.einst.wasserspiegel, $<HTMLInputElement>("wasser").checked);
}

let warten = 0;
aktion.aufbereiten = async () => void (await aufbereiten());
aktion.rechnen = async () => void (await rechnen());
aktion.zeichnen = zeichnen;
aktion.modellFaerben = modellFaerben;
aktion.spaeterRechnen = () => {
  clearTimeout(warten);
  einstellungenSpeichern(z.einst);
  warten = window.setTimeout(() => void rechnen(), 350);
};

// ---------- 3D: Zonen oder Foto, Wasser, Füllen ----------

function farbModusZeigen() {
  const wahl = $("farb-modus");
  wahl.hidden = !z.modell?.hatFoto;
  if (wahl.hidden) z.farbModus = "zonen";
  for (const b of wahl.querySelectorAll<HTMLElement>("button")) b.setAttribute("aria-pressed", String(b.dataset.modus === z.farbModus));
}
$("farb-modus").addEventListener("click", (ev) => {
  const modus = (ev.target as HTMLElement).closest<HTMLElement>("button[data-modus]")?.dataset.modus;
  if (modus !== "zonen" && modus !== "foto") return;
  z.farbModus = modus as FarbModus;
  farbModusZeigen();
  modellFaerben();
});
$("wasser").addEventListener("change", () => {
  fuellStopp();
  modellFaerben();
});

let fuellLauf = 0;
function fuellStopp() {
  fuellLauf++;
  $("fuell-anzeige").hidden = true;
  $("fuellen").textContent = "Teich füllen";
}
$("fuellen").addEventListener("click", () => {
  if (!z.erg || !z.modell || !z.erg.boden.length) return;
  const e = z.erg, m = z.modell, einst = z.einst;
  const kurve = new FuellKurve(e.boden, e.zellflaeche);
  const ziel = e.bezug - einst.wasserspiegel;
  const voll = kurve.volumen(ziel);
  const sohle = e.boden[0];
  const id = ++fuellLauf;
  const laenge = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 9000;
  const t0 = performance.now();
  $<HTMLInputElement>("wasser").checked = true;
  $("fuell-anzeige").hidden = false;
  $("fuellen").textContent = "Noch einmal füllen";
  // setTimeout statt requestAnimationFrame: läuft auch weiter, wenn der Tab kurz im Hintergrund ist.
  const schritt = () => {
    if (id !== fuellLauf) return;
    const a = laenge ? Math.min(1, (performance.now() - t0) / laenge) : 1;
    const v = voll * a;
    const h = a >= 1 ? ziel : kurve.hoehe(v, ziel);
    m.wasserAuf(h);
    $("fuell-liter").textContent = ganz(Math.round(v * 100) * 10);
    $("fuell-tiefe").textContent = `${Math.round(Math.max(0, h - sohle) * 100)} cm`;
    $("fuell-zeit").textContent = dauer((v * 1000) / einst.schlauch / 60);
    if (a < 1) setTimeout(schritt, 30);
  };
  m.wasserAuf(sohle);
  schritt();
});

// ---------- Material: teilen, kopieren, drucken ----------

const listeText = () => (z.erg ? materialText(z.erg, z.einst, z.dateiname) : "");
$("teilen").hidden = !teilenMoeglich();
$("drucken").hidden = inDerApp();
$("teilen").addEventListener("click", () => {
  if (z.erg) teilen("Teich-Scan", listeText()).catch(() => {});
});
$("kopieren").addEventListener("click", async () => {
  if (!z.erg) return;
  try {
    await navigator.clipboard.writeText(listeText());
    $("kopieren").textContent = "Kopiert ✓";
  } catch {
    $("kopieren").textContent = "Kopieren ging nicht";
  }
  setTimeout(() => ($("kopieren").textContent = "Kopieren"), 1800);
});
$("drucken").addEventListener("click", () => window.print());

// ---------- Laden ----------

async function datei(f: File) {
  status(`Lese ${f.name} …`);
  await kurzWarten();
  try {
    await netzUebernehmen(await dateiLesen(f), f.name.slice(0, 80), true);
  } catch (err) {
    status((err as Error).message, true);
  }
}

$<HTMLInputElement>("datei").addEventListener("change", (ev) => {
  const feld = ev.target as HTMLInputElement;
  const f = feld.files?.[0];
  if (f) void datei(f);
  feld.value = "";
});
const ablage = $("ablage");
ablage.addEventListener("dragover", (ev) => {
  ev.preventDefault();
  ablage.classList.add("drueber");
});
ablage.addEventListener("dragleave", () => ablage.classList.remove("drueber"));
ablage.addEventListener("drop", (ev) => {
  ev.preventDefault();
  ablage.classList.remove("drueber");
  const f = ev.dataTransfer?.files?.[0];
  if (f) void datei(f);
});

const beispiel = () => testgrube({ art: "stufen", laenge: 7, breite: 4.5, winkel: 20, rauschen: 0.003, farbig: true });
$("beispiel").addEventListener("click", () => void netzUebernehmen(beispiel(), "Beispielgrube 7 × 4,5 m", false));
$("beispiel-obj").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([alsObj(beispiel())], { type: "text/plain" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "beispielgrube.obj" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
});

// ---------- Einrichten ----------

// iPhone und iPad kennen die Endungen der Scan-Dateien nicht alle und würden sie in der Auswahl sonst ausgrauen.
if (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
  $("datei").removeAttribute("accept");
}

// Als Web-App vom Home-Bildschirm: Offline-Speicher einschalten, damit das Werkzeug auch ohne Netz im Garten läuft.
if ("serviceWorker" in navigator && !inDerApp() && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {
    /* ohne Offline-Speicher läuft die Seite trotzdem */
  });
}

reiterEinrichten();
formularEinrichten();
hilfeEinrichten(einfuehrungEinrichten(() => $("beispiel").click()));
kartenWerkzeugEinrichten();
beiReiterWechsel((r) => {
  if (r !== "3d") fuellStopp();
  if (r === "ergebnis") planZeichnen();
});
verlaufEinrichten(async (id) => {
  status("Scan wird geöffnet …");
  try {
    const s = await scanLaden(id);
    if (!s) return status("Dieser Scan ließ sich nicht mehr öffnen.", true);
    await netzUebernehmen(s.netz, s.name, false, id);
  } catch {
    status("Dieser Scan ließ sich nicht mehr öffnen.", true);
  }
}, (id, name) => {
  // Ist der umbenannte Scan gerade offen, den Namen auch oben in der Seite nachführen.
  if (z.scanId !== id) return;
  z.dateiname = name;
  reiterZeigen(reiterAktuell(), false);
});

// In der iPhone-App: Live-Scan über das LiDAR-Modul.
appBrueckeEinrichten({
  status,
  werte: () => ({ rand: z.einst.randzugabe, spiegel: z.einst.wasserspiegel }),
  uebernehmen: async (text, name) => {
    await kurzWarten();
    await netzUebernehmen(objLesen(text), name, true);
  },
});

let groesseWarten = 0;
window.addEventListener("resize", () => {
  clearTimeout(groesseWarten);
  groesseWarten = window.setTimeout(() => {
    zeichnen();
    planZeichnen();
  }, 150);
});
beiFarbwechsel(zeichnen);
