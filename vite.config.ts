import { defineConfig } from "vite";

/** Inhaltsrichtlinie für die gebaute Seite: nur eigene Dateien, keine Verbindungen nach außen. */
const RICHTLINIE =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob: data:; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'";

/** Dateien aus public/, die für den Betrieb ohne Netz mit in den Speicher gehören. */
const FEST = ["./", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

/**
 * Offline-Speicher (Service Worker): Die Seite selbst kommt zuerst aus dem Netz, damit neue Fassungen ankommen,
 * ohne Netz aus dem Speicher. Die übrigen Dateien haben eine Prüfsumme im Namen und kommen aus dem Speicher.
 */
const offlineSkript = (version: string, dateien: string[]) => `// Erzeugt beim Bauen (vite.config.ts). Nicht von Hand ändern.
const SPEICHER = "teich-scan-${version}";
const DATEIEN = ${JSON.stringify(dateien)};

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SPEICHER).then((c) => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((namen) => Promise.all(namen.filter((n) => n.startsWith("teich-scan-") && n !== SPEICHER).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

const ausDemSpeicher = () => caches.match("./", { ignoreSearch: true });

self.addEventListener("fetch", (e) => {
  const anfrage = e.request;
  if (anfrage.method !== "GET" || new URL(anfrage.url).origin !== self.location.origin) return;
  if (anfrage.mode === "navigate") {
    // Bei schwachem Netz im Garten nicht ewig warten: nach 3 Sekunden die gespeicherte Seite nehmen.
    const netz = fetch(anfrage).then((antwort) => {
      if (antwort.ok) {
        const kopie = antwort.clone();
        caches.open(SPEICHER).then((c) => c.put("./", kopie));
      }
      return antwort;
    });
    const wecker = new Promise((fertig) => setTimeout(fertig, 3000)).then(ausDemSpeicher);
    e.respondWith(Promise.race([netz, wecker.then((a) => a || netz)]).catch(() => ausDemSpeicher().then((a) => a || Response.error())));
    return;
  }
  e.respondWith(caches.match(anfrage).then((treffer) => treffer || fetch(anfrage)));
});
`;

/** Kurze Prüfsumme über die Dateinamen: ändert sich nur, wenn sich der Inhalt geändert hat. */
function kurzsumme(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export default defineConfig({
  // Relative Pfade: Die Seite läuft in einem Unterordner (GitHub Pages) genauso wie an der Wurzel.
  base: "./",
  server: { port: 5190, host: true },
  plugins: [
    {
      name: "inhaltsrichtlinie",
      apply: "build",
      transformIndexHtml: (html: string) =>
        html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${RICHTLINIE}" />`),
    },
    {
      name: "offline-speicher",
      apply: "build",
      generateBundle(this: { emitFile(datei: { type: "asset"; fileName: string; source: string }): void }, _optionen: unknown, paket: Record<string, unknown>) {
        const gebaut = Object.keys(paket).filter((name) => name.startsWith("assets/")).sort();
        this.emitFile({ type: "asset", fileName: "sw.js", source: offlineSkript(kurzsumme(gebaut.join("|")), [...FEST, ...gebaut]) });
      },
    },
  ],
  test: { environment: "node", testTimeout: 30000 },
} as never);
