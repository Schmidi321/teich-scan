import { bezugAuto, grubeFinden, huelle, kontur, konturLaenge, median, offenerRand, quantil, ringHoehen } from "./grube";
import { technik } from "./material";
import { feldBauen, folieAusrichten } from "./profile";
import { steileWaende, ueberlauf } from "./pruefung";
import type { Einstellungen, Ergebnis, Netz, Raster, Zone } from "./typen";

/**
 * Index der Tiefenzone; -1 = über der Oberkante.
 * `tiefe` zählt ab der Oberkante, die Zonengrenzen (`bis`) als Wassertiefe ab dem Wasserspiegel.
 * Eine Zone mit `bis` 0 nimmt den Uferrand zwischen Oberkante und Wasserspiegel auf.
 */
export function zoneVon(tiefe: number, zonen: Zone[], spiegel = 0): number {
  if (tiefe < 0) return -1;
  const w = tiefe - spiegel;
  for (let i = 0; i < zonen.length; i++) {
    const bis = zonen[i].bis;
    if (bis === null || w < bis) return i;
  }
  return zonen.length - 1;
}

/** Höhe des Rasters an einer Stelle (für angetippte Randpunkte). */
export function hoeheAn(r: Raster, a: number, b: number): number {
  const i = Math.floor((a - r.x0) / r.c), j = Math.floor((b - r.y0) / r.c);
  if (i < 0 || j < 0 || i >= r.nx || j >= r.ny) return NaN;
  return r.glatt[j * r.nx + i];
}

/**
 * Oberfläche: Summe der echten Netz-Dreiecke innerhalb des Umrisses. Senkrechte Wände stehen von oben gesehen
 * genau auf der Randlinie; sie zählen auch eine Zelle außerhalb, wenn sie unter der Oberkante liegen.
 */
function netzFlaeche(netz: Netz, r: Raster, maske: Uint8Array, bezug: number): number {
  const p = netz.pos, ix = netz.idx;
  const { nx, ny } = r;
  const nahe = new Uint8Array(maske.length);
  for (let k = 0; k < maske.length; k++) {
    if (!maske[k]) continue;
    const i = k % nx, j = (k - i) / nx;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj;
      if (ii >= 0 && jj >= 0 && ii < nx && jj < ny) nahe[jj * nx + ii] = 1;
    }
  }
  let summe = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const mx = (p[a] + p[b] + p[c]) / 3, my = (p[a + 1] + p[b + 1] + p[c + 1]) / 3, mh = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    if (mh > bezug + 0.1) continue;
    const i = Math.floor((mx - r.x0) / r.c), j = Math.floor((my - r.y0) / r.c);
    if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
    const k = j * nx + i;
    if (!maske[k] && !(nahe[k] && mh < bezug - 0.01)) continue;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    summe += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return summe;
}

const cm = (m: number) => `${Math.round(m * 100)} cm`;
const qm = (m2: number) => `${m2.toFixed(2).replace(".", ",")} m²`;

export function auswerten(netz: Netz, r: Raster, e: Einstellungen): Ergebnis | { fehler: string } {
  const hinweise: string[] = [];
  let bezug: number;
  let streuung: number;
  let quelle: Ergebnis["bezugQuelle"] = "auto";
  const getippt = e.randpunkte.map((p) => hoeheAn(r, p.a, p.b)).filter((h) => !Number.isNaN(h));
  if (getippt.length) {
    bezug = median(getippt);
    streuung = getippt.length > 1 ? Math.max(...getippt) - Math.min(...getippt) : 0;
    quelle = "randpunkte";
  } else {
    ({ bezug, streuung } = bezugAuto(r, e.schwelle));
  }
  if (!Number.isFinite(bezug)) return { fehler: "Im Scan wurde keine Oberfläche gefunden." };
  bezug += e.bezugKorrektur;

  const { maske, anzahl } = grubeFinden(r, bezug, e.schwelle);
  const zellflaeche = r.c * r.c;
  if (anzahl * zellflaeche < 0.2) {
    return { fehler: `Keine Grube gefunden: nichts liegt tiefer als ${cm(e.schwelle)} unter der Oberkante. Oberkante prüfen (Randpunkte antippen) oder die Achse „oben“ umstellen.` };
  }
  if (quelle === "auto") {
    const ring = ringHoehen(r, maske, 0.1, 0.4);
    if (ring.length > 20) streuung = quantil(ring, 0.9) - quantil(ring, 0.1);
  }

  const k = kontur(r, maske, bezug, e.schwelle);
  const umfang = konturLaenge(k);
  const hl = huelle(k);
  const F = feldBauen(r, maske, bezug);
  const folie = folieAusrichten(F, hl, e.randzugabe, e.zuschlag, e.glaettung);
  if (!folie.laengs || !folie.quer) return { fehler: "Die Grube ließ sich nicht schneiden." };

  let laengs = folie.laengs, quer = folie.quer;
  let [gl, gb] = folie.ausdehnung;
  let [bl, bb] = folie.bedarf;
  let winkel = folie.winkel;
  if (bb > bl) {
    [laengs, quer] = [quer, laengs];
    [gl, gb] = [gb, gl];
    [bl, bb] = [bb, bl];
    winkel += Math.PI / 2;
  }
  const ux = Math.cos(winkel), uy = Math.sin(winkel);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < hl.length; i += 2) {
    const pu = hl[i] * ux + hl[i + 1] * uy, pv = -hl[i] * uy + hl[i + 1] * ux;
    u0 = Math.min(u0, pu); u1 = Math.max(u1, pu); v0 = Math.min(v0, pv); v1 = Math.max(v1, pv);
  }
  const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
  const rechteck = { mitte: [mu * ux - mv * uy, mu * uy + mv * ux] as [number, number], winkel, laenge: u1 - u0, breite: v1 - v0 };
  const L = bl * (1 + e.zuschlag) + 2 * e.randzugabe;
  const B = bb * (1 + e.zuschlag) + 2 * e.randzugabe;

  let volumen = 0, tiefeMax = 0, tiefeK = 0, loecher = 0, ueber = 0;
  const boden = new Float32Array(anzahl);
  let nb = 0;
  const zonenFl = e.zonen.map((z) => ({ name: z.name, farbe: z.farbe, flaeche: 0 }));
  for (let i = 0; i < maske.length; i++) {
    if (!maske[i]) continue;
    const t = bezug - F.hf[i];
    if (nb < anzahl) boden[nb++] = F.hf[i];
    if (t > e.wasserspiegel) volumen += (t - e.wasserspiegel) * zellflaeche;
    if (t > tiefeMax) { tiefeMax = t; tiefeK = i; }
    if (r.status[i] === 2) loecher += zellflaeche;
    const z = zoneVon(t, e.zonen, e.wasserspiegel);
    if (z < 0) ueber += zellflaeche;
    else zonenFl[z].flaeche += zellflaeche;
  }
  const bodenSortiert = boden.subarray(0, nb).sort();
  const tech = technik(bodenSortiert, zellflaeche, bezug - e.wasserspiegel, umfang, volumen, e);
  const oberflaeche = netzFlaeche(netz, r, maske, bezug);
  const offen = offenerRand(r, maske);
  const ti = tiefeK % r.nx, tj = (tiefeK - ti) / r.nx;
  const faust = { laenge: gl + 2 * tiefeMax + 2 * e.randzugabe, breite: gb + 2 * tiefeMax + 2 * e.randzugabe };
  const unsicherheit = 0.015 * L + 0.02;

  if (loecher > 0.02) {
    hinweise.push(`Im Scan fehlen ${qm(loecher)} innerhalb der Grube (auf der Karte rot schraffiert). Dort ist die Höhe aus der Umgebung geschätzt. Besser diese Stellen nachscannen.`);
  }
  if (offen > 0.1) {
    hinweise.push(`Die Grube stößt auf etwa ${offen.toFixed(1).replace(".", ",")} m an den Rand des Scans. Dort fehlt das Gelände außen herum, Umriss und Folie können zu klein sein. Einmal ganz um die Grube herumgehen.`);
  }
  // Stößt die Grube an den Rand des Scans, ist der Rand dort unbekannt: dann keine Aussage zum Überlauf.
  const pruefung = { steil: steileWaende(r, maske, F.hf), ueberlauf: offen > 0.1 ? null : ueberlauf(r, tiefeK) };
  // Läuft das Wasser über, bevor der geplante Wasserspiegel erreicht ist?
  const fehlt = pruefung.ueberlauf ? bezug - e.wasserspiegel - pruefung.ueberlauf.hoehe : 0;
  if (fehlt > 0.01) {
    hinweise.push(`Der Teich läuft über, bevor der geplante Wasserspiegel erreicht ist: An der markierten Stelle auf der Karte liegt der Rand ${cm(fehlt)} zu tief. Dort den Rand anheben oder den Wasserspiegel in den Optionen tiefer setzen.`);
  } else if (streuung > 0.08) {
    hinweise.push(`Das Gelände am Rand ist ungleich hoch (${cm(streuung)} Unterschied). Als Oberkante zählt der Mittelwert. Für die echte Wasserlinie Randpunkte auf der Karte antippen.`);
  }
  if (pruefung.steil.ab45 > 1) {
    hinweise.push(`Etwa ${pruefung.steil.ab45.toFixed(1).replace(".", ",")} m² der Wände sind steiler als 45°. Auf so steilen Flächen bleibt loses Substrat nicht liegen.`);
  }
  const abweichung = (faust.laenge - L) / L;
  if (Math.abs(abweichung) > 0.05) {
    hinweise.push(`Die Faustformel liegt bei der Länge ${abweichung > 0 ? "um " + cm(faust.laenge - L) + " zu hoch" : "um " + cm(L - faust.laenge) + " zu niedrig"}. Maßgeblich ist der gemessene Schnitt.`);
  }

  return {
    bezug,
    bezugQuelle: quelle,
    randStreuung: streuung,
    folie: { laenge: L, breite: B, flaeche: L * B, winkel },
    profilLaengs: laengs,
    profilQuer: quer,
    faust,
    grube: { laenge: gl, breite: gb },
    rechteck,
    umfang,
    oberflaeche,
    vlies: oberflaeche + umfang * e.randzugabe,
    ufermatten: umfang * (1 + e.zuschlag),
    volumen,
    tiefeMax,
    tiefePunkt: [r.x0 + (ti + 0.5) * r.c, r.y0 + (tj + 0.5) * r.c],
    zonen: zonenFl,
    ueberOberkante: ueber,
    loecherFlaeche: loecher,
    offenerRand: offen,
    unsicherheit,
    hinweise,
    technik: tech,
    pruefung,
    boden: bodenSortiert,
    zellflaeche,
    maske,
    kontur: k,
  };
}
