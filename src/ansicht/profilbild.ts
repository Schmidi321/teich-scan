import type { Profil, Zone } from "../kern/typen";

const komma = (x: number, n = 2) => x.toFixed(n).replace(".", ",");

/**
 * Schnitt als Seitenansicht: Erdreich unten, Oberkante und Wasserspiegel oben, Tiefenzonen (ab dem Wasserspiegel) als Bänder.
 * Die Höhe ist überhöht dargestellt, sonst wäre ein 8 m langer und 1 m tiefer Teich nur ein Strich.
 */
export function profilZeichnen(canvas: HTMLCanvasElement, p: Profil, bezug: number, zonen: Zone[], spiegel: number, farbe: string, dunkel = false) {
  const stift = dunkel
    ? { text: "#d1d1d6", gitter: "rgba(255,255,255,0.14)", blau: "#7cc4ff", erde: "#6e5f47" }
    : { text: "#374151", gitter: "rgba(55,65,81,0.15)", blau: "#0369a1", erde: "#b9a27c" };
  const breite = canvas.clientWidth || 600;
  const hoehe = 190;
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(breite * dpr);
  canvas.height = Math.round(hoehe * dpr);
  canvas.style.height = `${hoehe}px`;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, breite, hoehe);

  const pt = p.punkte;
  let sMax = 0, tMax = 0.1;
  for (let i = 0; i < pt.length; i += 2) {
    sMax = Math.max(sMax, pt[i]);
    tMax = Math.max(tMax, bezug - pt[i + 1]);
  }
  const links = 44, rechts = 12, oben = 14, unten = 26;
  const sx = (breite - links - rechts) / Math.max(sMax, 0.1);
  const sy = (hoehe - oben - unten) / (tMax * 1.08);
  const X = (s: number) => links + s * sx;
  const Y = (t: number) => oben + t * sy;

  // Zonenbänder
  let von = 0;
  for (const z of zonen) {
    const bis = z.bis === null ? tMax * 1.08 : z.bis + spiegel;
    if (von < tMax * 1.08) {
      ctx.fillStyle = z.farbe + "33";
      ctx.fillRect(links, Y(von), breite - links - rechts, Y(Math.min(bis, tMax * 1.08)) - Y(von));
    }
    von = bis;
  }

  // Wasser vom Wasserspiegel bis zum Grund, in den Farben der tiefen Zonen. Das Erdreich deckt danach alles unter dem Schnitt ab.
  if (tMax > spiegel) {
    const wasser = ctx.createLinearGradient(0, Y(spiegel), 0, Y(tMax));
    wasser.addColorStop(0, "rgba(106,166,200,0.5)");
    wasser.addColorStop(1, "rgba(74,126,166,0.85)");
    ctx.fillStyle = wasser;
    ctx.fillRect(links, Y(spiegel), breite - links - rechts, Y(tMax) - Y(spiegel));
  }

  // Erdreich unter dem Schnitt
  ctx.beginPath();
  ctx.moveTo(X(0), Y(bezug - pt[1]));
  for (let i = 2; i < pt.length; i += 2) ctx.lineTo(X(pt[i]), Y(bezug - pt[i + 1]));
  ctx.lineTo(X(pt[pt.length - 2]), hoehe - unten);
  ctx.lineTo(X(0), hoehe - unten);
  ctx.closePath();
  ctx.fillStyle = stift.erde;
  ctx.fill();

  // Folie = der Schnitt
  ctx.beginPath();
  for (let i = 0; i < pt.length; i += 2) {
    const x = X(pt[i]), y = Y(bezug - pt[i + 1]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = farbe;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Oberkante
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = stift.blau;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(links, Y(0));
  ctx.lineTo(breite - rechts, Y(0));
  ctx.stroke();
  ctx.setLineDash([]);

  // Wasserspiegel
  if (spiegel > 0) {
    ctx.strokeStyle = stift.blau;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(links, Y(spiegel));
    ctx.lineTo(breite - rechts, Y(spiegel));
    ctx.stroke();
    ctx.fillStyle = stift.blau;
    ctx.font = "11px system-ui, sans-serif";
    // In der Mitte ist die Grube am tiefsten, dort stößt die Schrift nicht ans Ufer.
    ctx.textAlign = "center";
    ctx.fillText("Wasserspiegel", (links + breite - rechts) / 2, Y(spiegel) + 13);
  }

  // Achsen
  ctx.fillStyle = stift.text;
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "right";
  const tSchritt = tMax > 1 ? 0.5 : 0.2;
  for (let t = 0; t <= tMax * 1.05; t += tSchritt) {
    ctx.fillText(`${Math.round(t * 100)} cm`, links - 5, Y(t) + 4);
    ctx.fillStyle = stift.gitter;
    ctx.fillRect(links, Y(t), breite - links - rechts, 1);
    ctx.fillStyle = stift.text;
  }
  ctx.textAlign = "center";
  const sSchritt = sMax > 8 ? 2 : 1;
  for (let s = 0; s <= sMax + 1e-6; s += sSchritt) ctx.fillText(`${s} m`, X(s), hoehe - 8);
  ctx.textAlign = "left";
  return `abgewickelt ${komma(p.laenge)} m, waagerecht ${komma(sMax)} m`;
}
