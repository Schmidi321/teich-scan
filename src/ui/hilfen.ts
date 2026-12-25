/** Kleine Helfer für die Oberfläche: Elemente holen, Zahlen deutsch schreiben, Text sicher in HTML setzen. */

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const komma = (x: number, n = 2) => x.toLocaleString("de-DE", { minimumFractionDigits: n, maximumFractionDigits: n });
export const cm = (m: number) => `${Math.round(m * 100)} cm`;
export const ganz = (x: number) => Math.round(x).toLocaleString("de-DE");
export const euro = (x: number) => `${x.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/** Stunden als „5:20 h“ bzw. „45 min“. */
export const dauer = (h: number) => {
  if (!Number.isFinite(h)) return "–";
  const min = Math.round(h * 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`;
};

/** Text für HTML entschärfen. Alles, was aus Dateien, Eingaben oder dem Speicher kommt, geht hier durch. */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Nur echte Farbwerte der Form #rrggbb durchlassen (für style-Angaben). */
export const farbeSicher = (f: string) => (/^#[0-9a-f]{6}$/i.test(f) ? f : "#9ca3af");

const dunkelFrage = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
export const istDunkel = () => !!dunkelFrage?.matches;
export const beiFarbwechsel = (tun: () => void) => dunkelFrage?.addEventListener("change", tun);

/** Kurz Luft lassen, damit die Statuszeile erscheint. Kein requestAnimationFrame: das steht still, solange der Tab im Hintergrund ist. */
export const kurzWarten = () => new Promise<void>((r) => setTimeout(r, 30));
