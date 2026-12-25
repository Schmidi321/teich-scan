// Packt das gebaute Web-Werkzeug (dist/) in eine einzige HTML-Seite für die App: mobile/werkzeug.ts.
// Aufruf über `npm run app` (baut vorher mit vite).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dist = "dist";
let html = readFileSync(join(dist, "index.html"), "utf8");

// In der App gibt es weder Home-Bildschirm-Verknüpfung noch Offline-Speicher: Diese Verweise liefen dort ins Leere.
html = html.replace(/\s*<link rel="(?:manifest|apple-touch-icon|icon)"[^>]*>/g, "");
html = html.replace(/<link rel="stylesheet"[^>]*href="(?:\.\/|\/)([^"]+)"[^>]*>/g, (_, pfad) => `<style>${readFileSync(join(dist, pfad), "utf8")}</style>`);
const skripte = [];
html = html.replace(/<script type="module"[^>]*src="(?:\.\/|\/)([^"]+)"[^>]*><\/script>/g, (_, pfad) => {
  const code = readFileSync(join(dist, pfad), "utf8").replace(/<\/script/gi, "<\\/script");
  skripte.push(code);
  return `<script type="module">${code}</script>`;
});
if (/(src|href)="(\.\/|\/)?assets\//.test(html)) throw new Error("Es sind noch Verweise auf dist/assets übrig.");
if (skripte.length !== 1) throw new Error(`Erwartet wird genau ein Skript, gefunden: ${skripte.length}`);

// Inhaltsrichtlinie für die App: Nur genau dieses eine Skript darf laufen (per Prüfsumme), keine Verbindung nach außen.
const summe = createHash("sha256").update(skripte[0], "utf8").digest("base64");
const richtlinie = `default-src 'none'; script-src 'sha256-${summe}'; style-src 'unsafe-inline'; img-src data: blob:; connect-src blob: data:; base-uri 'none'; form-action 'none'`;
const meta = /<meta http-equiv="Content-Security-Policy" content="[^"]*" \/>/;
if (!meta.test(html)) throw new Error("Die Inhaltsrichtlinie aus dem Build fehlt in dist/index.html.");
html = html.replace(meta, `<meta http-equiv="Content-Security-Policy" content="${richtlinie}" />`);

writeFileSync("mobile/werkzeug.ts", `// Erzeugt mit \`npm run app\` aus dem Web-Werkzeug. Nicht von Hand ändern.\nexport const WERKZEUG_HTML = ${JSON.stringify(html)};\n`);
// Dieselbe Seite als Datei, um sie im Browser mit der App-Richtlinie zu prüfen.
writeFileSync(join(dist, "app-test.html"), html);
console.log(`mobile/werkzeug.ts geschrieben (${Math.round(html.length / 1024)} KB)`);
