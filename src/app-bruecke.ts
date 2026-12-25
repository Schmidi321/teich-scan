/**
 * Verbindung zur iPhone-App (mobile/App.tsx). Die App setzt `window.teichApp` vor dem Laden,
 * öffnet auf Nachricht {typ: "scannen"} den Live-Scan und reicht das Netz als OBJ-Text in Teilen zurück.
 * {typ: "teilen"} öffnet das Teilen-Blatt von iOS.
 */

declare global {
  interface Window {
    teichApp?: { lidar: boolean };
    ReactNativeWebView?: { postMessage(text: string): void };
    teichScanStart?: () => void;
    teichScanTeil?: (text: string) => void;
    teichScanFertig?: (name: string) => void;
    teichScanFehler?: (meldung: string) => void;
    teichScanAbbruch?: () => void;
  }
}

interface Bruecke {
  status: (text: string, fehler?: boolean) => void;
  uebernehmen: (obj: string, name: string) => Promise<void>;
  /** Randzugabe und Wasserspiegel (m) für die Werte während des Scans. */
  werte: () => { rand: number; spiegel: number };
}

/** Ein Scan als Text darf höchstens so groß werden (Zeichen). Schützt vor endlosem Nachschub. */
const MAX_ZEICHEN = 400 * 1024 * 1024;
const FARBE_MERKEN = "teich-scan-farbe";

export const inDerApp = () => !!window.teichApp && !!window.ReactNativeWebView;

/** true, wenn sich Text teilen lässt (in der App über iOS, im Browser über die Web-Share-Funktion). */
export const teilenMoeglich = () => inDerApp() || typeof navigator.share === "function";

export async function teilen(titel: string, text: string) {
  if (inDerApp()) window.ReactNativeWebView!.postMessage(JSON.stringify({ typ: "teilen", titel, text }));
  else await navigator.share({ title: titel, text });
}

export function appBrueckeEinrichten({ status, uebernehmen, werte }: Bruecke) {
  const app = window.ReactNativeWebView;
  if (!window.teichApp || !app) return;
  const knopf = document.getElementById("app-scan") as HTMLButtonElement;
  const farbe = document.getElementById("app-farbe") as HTMLInputElement;
  let teile: string[] = [];
  let zeichen = 0;

  // iOS kennt die Endungen .obj und .ply nicht als Dateitypen und würde solche Dateien sonst ausgrauen.
  document.getElementById("datei")?.removeAttribute("accept");
  // Der Download einer Beispieldatei geht in der App nicht.
  document.getElementById("beispiel-obj")?.setAttribute("hidden", "");

  if (window.teichApp.lidar) {
    knopf.hidden = false;
    document.getElementById("farbe-zeile")!.hidden = false;
    try {
      farbe.checked = localStorage.getItem(FARBE_MERKEN) !== "0";
    } catch { /* ohne Speicher bleibt Farbe an */ }
    farbe.addEventListener("change", () => {
      try {
        localStorage.setItem(FARBE_MERKEN, farbe.checked ? "1" : "0");
      } catch { /* ohne Speicher geht es auch */ }
    });
    knopf.addEventListener("click", () => {
      status("Der Scan läuft …");
      app.postMessage(JSON.stringify({ typ: "scannen", farbe: farbe.checked, ...werte() }));
    });
  } else {
    status("Dieses iPhone hat keinen LiDAR-Scanner. Scans aus einer anderen App lassen sich aber laden.");
  }

  window.teichScanStart = () => {
    teile = [];
    zeichen = 0;
    status("Scan wird übernommen …");
  };
  window.teichScanTeil = (text) => {
    if (typeof text !== "string") return;
    zeichen += text.length;
    if (zeichen <= MAX_ZEICHEN) teile.push(text);
  };
  window.teichScanFertig = (name) => {
    const text = teile.join("");
    const zuGross = zeichen > MAX_ZEICHEN;
    teile = [];
    zeichen = 0;
    if (zuGross) return status("Der Scan ist zu groß geworden. Bitte eine kleinere Fläche scannen.", true);
    uebernehmen(text, String(name).slice(0, 80)).catch((err: unknown) => status(`Der Scan ließ sich nicht lesen: ${(err as Error).message}`, true));
  };
  window.teichScanFehler = (meldung) => status(String(meldung).slice(0, 300), true);
  window.teichScanAbbruch = () => status("Scan abgebrochen.");
}
