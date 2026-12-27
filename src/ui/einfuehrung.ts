import { $ } from "./hilfen";

const GESEHEN = "teich-scan-einfuehrung";

function gesehen() {
  try {
    return localStorage.getItem(GESEHEN) === "1";
  } catch {
    // Ohne Speicher nicht bei jedem Start von vorn anfangen.
    return true;
  }
}

function merken() {
  try {
    localStorage.setItem(GESEHEN, "1");
  } catch {
    /* ohne Speicher geht es auch */
  }
}

/**
 * Einführung beim ersten Start: drei Seiten zum Wischen, jederzeit zu überspringen.
 * `beispiel` lädt am Ende die Beispielgrube. Gibt die Funktion zurück, die sie erneut öffnet (für die Hilfe).
 */
export function einfuehrungEinrichten(beispiel: () => void): () => void {
  const blatt = $<HTMLDialogElement>("einfuehrung");
  const seiten = $("einf-seiten");
  const punkte = $("einf-punkte");
  const weiter = $("einf-weiter");
  const zumBeispiel = $("einf-beispiel");
  const anzahl = seiten.children.length;
  let aktuell = 0;

  const zeigen = (nr: number) => {
    aktuell = Math.max(0, Math.min(anzahl - 1, nr));
    [...punkte.children].forEach((p, i) => p.classList.toggle("an", i === aktuell));
    punkte.setAttribute("aria-label", `Seite ${aktuell + 1} von ${anzahl}`);
    const letzte = aktuell === anzahl - 1;
    weiter.textContent = letzte ? "Los geht\u2019s" : "Weiter";
    zumBeispiel.hidden = !letzte;
  };
  const gehe = (nr: number) => seiten.scrollTo({ left: nr * seiten.clientWidth });
  const schliessen = () => {
    merken();
    if (blatt.open) blatt.close();
  };

  // Beim Wischen die Punkte und den Knopf nachführen.
  seiten.addEventListener("scroll", () => {
    const nr = Math.round(seiten.scrollLeft / Math.max(1, seiten.clientWidth));
    if (nr !== aktuell) zeigen(nr);
  });
  weiter.addEventListener("click", () => (aktuell === anzahl - 1 ? schliessen() : gehe(aktuell + 1)));
  zumBeispiel.addEventListener("click", () => {
    schliessen();
    beispiel();
  });
  $("einf-weg").addEventListener("click", schliessen);
  // Auch die Esc-Taste zählt als „gesehen“.
  blatt.addEventListener("close", merken);

  // In der App mit LiDAR geht der Scan direkt, sonst über eine Scan-Datei.
  const app = window.teichApp;
  if (app) {
    $("einf-scanweg").textContent = app.lidar
      ? "Die Kamera fragt erst um Erlaubnis, wenn du auf „Grube jetzt scannen“ tippst."
      : "Dieses Gerät hat keinen LiDAR-Scanner. Scan-Dateien von einem anderen Gerät lassen sich laden.";
  }

  const oeffnen = () => {
    if (!blatt.open) blatt.showModal();
    seiten.scrollTo({ left: 0, behavior: "auto" });
    zeigen(0);
  };
  if (!gesehen()) oeffnen();
  return oeffnen;
}
