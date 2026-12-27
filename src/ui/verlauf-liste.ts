import { scanListe, scanLoeschen, scanName, type ScanKopf } from "../verlauf";
import { $, esc } from "./hilfen";

const datum = (t: number) => new Date(t).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

function zeile(k: ScanKopf) {
  const unter = [datum(k.datum), k.kurz, k.farbig ? "in Farbe" : ""].filter(Boolean).map(esc).join(" · ");
  return `<li class="verlauf-zeile" data-id="${Number(k.id)}">
    <button type="button" class="oeffnen"><b>${esc(k.name)}</b><small>${unter}</small></button>
    <button type="button" class="nennen" aria-label="Scan ${esc(k.name)} umbenennen"><svg class="symbol"><use href="#i-stift" /></svg></button>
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

/** Name direkt in der Zeile ändern: Eingabefeld statt Titel, Enter oder Verlassen speichert, Esc bricht ab. */
function umbenennen(li: HTMLElement, id: number, umbenannt: (id: number, name: string) => void) {
  const titel = li.querySelector<HTMLElement>(".oeffnen b");
  if (!titel || li.querySelector("input")) return;
  const alt = titel.textContent ?? "";
  const feld = Object.assign(document.createElement("input"), { type: "text", value: alt, maxLength: 80, className: "name-feld" });
  feld.setAttribute("aria-label", "Name des Scans");
  feld.enterKeyHint = "done";
  li.querySelector(".oeffnen")!.replaceWith(feld);
  feld.focus();
  feld.select();
  let fertig = false;
  const ende = (speichern: boolean) => {
    if (fertig) return;
    fertig = true;
    const neu = feld.value.trim();
    if (!speichern || !neu || neu === alt) return void verlaufZeigen();
    scanName(id, neu).then(
      () => {
        umbenannt(id, neu.slice(0, 80));
        void verlaufZeigen();
      },
      () => void verlaufZeigen(),
    );
  };
  feld.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") ende(true);
    else if (ev.key === "Escape") ende(false);
  });
  feld.addEventListener("blur", () => ende(true));
}

export function verlaufEinrichten(oeffnen: (id: number) => void, umbenannt: (id: number, name: string) => void) {
  $("verlauf").addEventListener("click", (ev) => {
    const ziel = ev.target as HTMLElement;
    const li = ziel.closest<HTMLElement>(".verlauf-zeile");
    const id = Number(li?.dataset.id);
    if (!li || !Number.isInteger(id)) return;
    if (ziel.closest(".nennen")) return umbenennen(li, id, umbenannt);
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
