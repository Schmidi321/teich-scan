import { scanListe, scanLoeschen, type ScanKopf } from "../verlauf";
import { $, esc } from "./hilfen";

const datum = (t: number) => new Date(t).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

function zeile(k: ScanKopf) {
  const unter = [datum(k.datum), k.kurz, k.farbig ? "in Farbe" : ""].filter(Boolean).map(esc).join(" · ");
  return `<li class="verlauf-zeile" data-id="${Number(k.id)}">
    <button type="button" class="oeffnen"><b>${esc(k.name)}</b><small>${unter}</small></button>
    <button type="button" class="weg" aria-label="Scan ${esc(k.name)} löschen"><svg class="symbol"><use href="#i-weg" /></svg></button>
  </li>`;
}

/** Liste „Letzte Scans“ neu füllen. Ohne IndexedDB bleibt sie einfach weg. */
export async function verlaufZeigen() {
  let liste: ScanKopf[] = [];
  try {
    liste = await scanListe();
  } catch {
    /* kein Speicher: keine Liste */
  }
  $("verlauf-box").hidden = liste.length === 0;
  $("verlauf").innerHTML = liste.map(zeile).join("");
}

export function verlaufEinrichten(oeffnen: (id: number) => void) {
  $("verlauf").addEventListener("click", (ev) => {
    const ziel = ev.target as HTMLElement;
    const li = ziel.closest<HTMLElement>(".verlauf-zeile");
    const id = Number(li?.dataset.id);
    if (!li || !Number.isInteger(id)) return;
    const weg = ziel.closest<HTMLElement>(".weg");
    if (!weg) {
      if (ziel.closest(".oeffnen")) oeffnen(id);
      return;
    }
    // Löschen erst beim zweiten Tippen: das lässt sich nicht rückgängig machen.
    if (!weg.classList.contains("sicher")) {
      weg.classList.add("sicher");
      weg.textContent = "Löschen";
      setTimeout(() => void verlaufZeigen(), 4000);
      return;
    }
    scanLoeschen(id).then(verlaufZeigen, verlaufZeigen);
  });
  void verlaufZeigen();
}
