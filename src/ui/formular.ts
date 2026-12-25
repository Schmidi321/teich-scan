import { VORGABE, zonenSortieren } from "../einstellungen";
import { NUTZUNG, type Nutzung } from "../kern/material";
import type { Einheit, Oben } from "../kern/netz";
import type { Preise } from "../kern/typen";
import { aktion, z } from "../zustand";
import { $, esc, farbeSicher } from "./hilfen";

/** Füllt alle Felder neu aus den Einstellungen (nach dem Zurücksetzen). */
const auffrischen: (() => void)[] = [];

function zahlFeld(id: string, lesen: () => number, schreiben: (v: number) => void, leerBeiNull = false) {
  const el = $<HTMLInputElement>(id);
  const zeigen = () => {
    const v = Math.round(lesen() * 1000) / 1000;
    el.value = leerBeiNull && v === 0 ? "" : String(v);
  };
  zeigen();
  auffrischen.push(zeigen);
  el.addEventListener("input", () => {
    const v = el.value.trim() === "" && leerBeiNull ? 0 : Number(el.value.replace(",", "."));
    if (!Number.isFinite(v)) return;
    schreiben(v);
    aktion.spaeterRechnen();
  });
}

const zwischen = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function zonenZeigen() {
  const zonen = z.einst.zonen;
  $("zonen").innerHTML = zonen
    .map((zo, i) => {
      const letzte = i === zonen.length - 1;
      return `<div class="zone" data-i="${i}">
        <input type="color" value="${farbeSicher(zo.farbe)}" aria-label="Farbe ${esc(zo.name)}" data-feld="farbe" />
        <input type="text" value="${esc(zo.name)}" maxlength="40" aria-label="Name der Zone" data-feld="name" />
        <span class="eingabe">${letzte ? "bis unten" : `bis <input type="number" inputmode="decimal" min="0" max="400" step="1" value="${Math.round((zo.bis ?? 0) * 100)}" aria-label="Wassertiefe bis in cm" data-feld="bis" /> cm`}</span>
        <button type="button" class="weg" aria-label="Zone ${esc(zo.name)} entfernen" data-feld="weg" ${zonen.length <= 1 ? "disabled" : ""}>×</button>
      </div>`;
    })
    .join("");
}

export function formularEinrichten() {
  const e = () => z.einst;
  zahlFeld("randzugabe", () => e().randzugabe * 100, (v) => (e().randzugabe = zwischen(v, 0, 200) / 100));
  zahlFeld("zuschlag", () => e().zuschlag * 100, (v) => (e().zuschlag = zwischen(v, 0, 20) / 100));
  zahlFeld("wasserspiegel", () => e().wasserspiegel * 100, (v) => (e().wasserspiegel = zwischen(v, 0, 50) / 100));
  zahlFeld("substrat", () => e().substrat * 100, (v) => (e().substrat = zwischen(v, 0, 50) / 100));
  zahlFeld("schlauch", () => e().schlauch, (v) => (e().schlauch = zwischen(v, 1, 200)));
  zahlFeld("korrektur", () => e().bezugKorrektur * 100, (v) => (e().bezugKorrektur = zwischen(v, -100, 100) / 100));
  zahlFeld("schwelle", () => e().schwelle * 100, (v) => (e().schwelle = zwischen(v, 0.5, 30) / 100));
  zahlFeld("glaettung", () => e().glaettung * 100, (v) => (e().glaettung = zwischen(v, 0, 10) / 100));
  for (const k of Object.keys(VORGABE.preise) as (keyof Preise)[]) {
    zahlFeld(`preis-${k}`, () => e().preise[k], (v) => (e().preise[k] = zwischen(v, 0, 100000)), true);
  }

  const nutzung = $<HTMLSelectElement>("nutzung");
  const nutzungZeigen = () => (nutzung.value = e().nutzung);
  nutzungZeigen();
  auffrischen.push(nutzungZeigen);
  nutzung.addEventListener("change", () => {
    e().nutzung = (Object.hasOwn(NUTZUNG, nutzung.value) ? nutzung.value : "natur") as Nutzung;
    aktion.spaeterRechnen();
  });

  const OBEN: Oben[] = ["auto", "+y", "-y", "+z", "-z"];
  const EINHEIT: Einheit[] = ["auto", "m", "cm", "mm"];
  $<HTMLSelectElement>("oben").addEventListener("change", (ev) => {
    const v = (ev.target as HTMLSelectElement).value as Oben;
    z.oben = OBEN.includes(v) ? v : "auto";
    z.einst.randpunkte = [];
    void aktion.aufbereiten();
  });
  $<HTMLSelectElement>("einheit").addEventListener("change", (ev) => {
    const v = (ev.target as HTMLSelectElement).value as Einheit;
    z.einheit = EINHEIT.includes(v) ? v : "auto";
    z.einst.randpunkte = [];
    void aktion.aufbereiten();
  });

  // ---------- Tiefenzonen ----------
  const zonen = $("zonen");
  zonen.addEventListener("input", (ev) => {
    const el = ev.target as HTMLInputElement;
    const zeile = el.closest<HTMLElement>(".zone");
    const zo = zeile ? z.einst.zonen[Number(zeile.dataset.i)] : undefined;
    if (!zo) return;
    if (el.dataset.feld === "farbe") zo.farbe = farbeSicher(el.value);
    else if (el.dataset.feld === "name") zo.name = el.value.slice(0, 40);
    else if (el.dataset.feld === "bis") {
      const v = Number(el.value);
      if (!Number.isFinite(v) || v < 0) return;
      zo.bis = Math.min(v, 400) / 100;
    }
    aktion.spaeterRechnen();
  });
  zonen.addEventListener("change", (ev) => {
    if ((ev.target as HTMLElement).dataset.feld === "bis") {
      zonenSortieren(z.einst.zonen);
      zonenZeigen();
    }
  });
  zonen.addEventListener("click", (ev) => {
    const el = ev.target as HTMLElement;
    if (el.dataset.feld !== "weg" || z.einst.zonen.length <= 1) return;
    z.einst.zonen.splice(Number(el.closest<HTMLElement>(".zone")!.dataset.i), 1);
    zonenSortieren(z.einst.zonen);
    zonenZeigen();
    aktion.spaeterRechnen();
  });
  $("zone-neu").addEventListener("click", () => {
    if (z.einst.zonen.length >= 12) return;
    const tiefste = z.einst.zonen.filter((zo) => zo.bis !== null).reduce((m, zo) => Math.max(m, zo.bis!), 0);
    z.einst.zonen.splice(z.einst.zonen.length - 1, 0, { name: "Neue Zone", bis: Math.round((tiefste + 0.3) * 100) / 100, farbe: "#9ca3af" });
    zonenSortieren(z.einst.zonen);
    zonenZeigen();
    aktion.spaeterRechnen();
  });
  zonenZeigen();
  auffrischen.push(zonenZeigen);

  // ---------- Zurücksetzen: erst beim zweiten Tippen ----------
  const zurueck = $<HTMLButtonElement>("zuruecksetzen");
  let sicher = 0;
  zurueck.addEventListener("click", () => {
    if (!sicher) {
      zurueck.textContent = "Wirklich alles zurücksetzen?";
      sicher = window.setTimeout(() => {
        sicher = 0;
        zurueck.textContent = "Alle Optionen zurücksetzen";
      }, 4000);
      return;
    }
    clearTimeout(sicher);
    sicher = 0;
    zurueck.textContent = "Alle Optionen zurücksetzen";
    z.einst = { ...structuredClone(VORGABE), randpunkte: z.einst.randpunkte };
    for (const f of auffrischen) f();
    aktion.spaeterRechnen();
  });

  // ---------- Blatt öffnen und schließen ----------
  const blatt = $<HTMLDialogElement>("optionen");
  $("optionen-auf").addEventListener("click", () => blatt.showModal());
  $("optionen-zu").addEventListener("click", () => blatt.close());
  // Tippen neben das Blatt schließt es.
  blatt.addEventListener("click", (ev) => {
    if (ev.target === blatt) blatt.close();
  });
}
