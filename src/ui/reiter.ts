import { aktion, z } from "../zustand";
import { $ } from "./hilfen";

export type Reiter = "scan" | "ergebnis" | "karte" | "3d" | "material";

const TITEL: Record<Reiter, string> = { scan: "Teich-Scan", ergebnis: "Ergebnis", karte: "Karte", "3d": "3D-Ansicht", material: "Material" };
const REITER = Object.keys(TITEL) as Reiter[];
let aktuell: Reiter = "scan";
const beimWechsel: ((r: Reiter) => void)[] = [];

export const reiterAktuell = () => aktuell;
export const beiReiterWechsel = (tun: (r: Reiter) => void) => void beimWechsel.push(tun);

/** Reiter zeigen. Ohne geladenen Scan steht statt der Auswertung ein Hinweis mit dem Weg zum Scan. */
export function reiterZeigen(name: Reiter, nachOben = true) {
  aktuell = name;
  const zeige = name !== "scan" && !z.erg ? "leer" : name;
  for (const s of document.querySelectorAll<HTMLElement>(".seite")) s.hidden = s.dataset.seite !== zeige;
  for (const b of document.querySelectorAll<HTMLElement>(".reiter button")) {
    if (b.dataset.reiter === name) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  $("titel").textContent = TITEL[name];
  $("untertitel").textContent = name === "scan" || !z.erg ? "Folie, Wasser und Material aus dem Scan deiner Teichgrube" : z.dateiname;
  if (nachOben) window.scrollTo(0, 0);
  // Das 3D-Bild nur rechnen, solange es zu sehen ist.
  z.modell?.laufen(zeige === "3d");
  if (zeige === "karte") aktion.zeichnen();
  for (const f of beimWechsel) f(name);
}

export function reiterEinrichten() {
  document.querySelector(".reiter")!.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button[data-reiter]");
    const name = b?.dataset.reiter as Reiter | undefined;
    if (name && REITER.includes(name)) reiterZeigen(name);
  });
  for (const b of document.querySelectorAll<HTMLElement>("[data-gehe]")) {
    b.addEventListener("click", () => reiterZeigen("scan"));
  }
}

let meldungWeg = 0;
/** Fehler kurz über der Reiterleiste zeigen, egal welcher Reiter offen ist. */
export function meldung(text: string) {
  const m = $("meldung");
  m.textContent = text;
  m.hidden = false;
  clearTimeout(meldungWeg);
  meldungWeg = window.setTimeout(() => (m.hidden = true), 6000);
}
