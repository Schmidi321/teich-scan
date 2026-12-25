import type { Einstellungen, Ergebnis, Raster } from "../kern/typen";
import { komma } from "./hilfen";

/**
 * Folienplan oben im Ergebnis: die echte Grube von oben, in Folienrichtung gedreht, in ihrem Stück Folie, mit den Bestellmaßen.
 * `grube` ist das Grundbild nur der Grube (außen durchsichtig). `anteil` 0 bis 1 lässt die Folie sich aufziehen.
 */
export function folienplanZeichnen(canvas: HTMLCanvasElement, erg: Ergebnis, einst: Einstellungen, r: Raster, grube: HTMLCanvasElement, anteil = 1) {
  const breite = canvas.clientWidth;
  if (!breite) return;
  const { mitte, winkel, laenge, breite: rb } = erg.rechteck;
  const hl = laenge / 2 + einst.randzugabe, hb = rb / 2 + einst.randzugabe;
  // Platz für die Maßlinien links und unten.
  const links = 34, rechts = 6, oben = 6, unten = 34;
  const s = Math.min((breite - links - rechts) / (2 * hl), 230 / (2 * hb));
  const hoehe = Math.round(2 * hb * s + oben + unten);
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(breite * dpr);
  canvas.height = Math.round(hoehe * dpr);
  canvas.style.height = `${hoehe}px`;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, breite, hoehe);

  const w = 2 * hl * s, h = 2 * hb * s;
  const x0 = links + (breite - links - rechts - w) / 2, y0 = oben;
  const cx = x0 + w / 2, cy = y0 + h / 2;
  const a = Math.min(1, Math.max(0, anteil));

  // Die Folie: helles Blatt, dessen Rand sich aufzieht.
  ctx.beginPath();
  ctx.roundRect(x0, y0, w, h, 6);
  ctx.fillStyle = `rgba(255,255,255,${0.16 * a})`;
  ctx.fill();
  const umfang = 2 * (w + h);
  ctx.setLineDash([umfang * a, umfang]);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);

  // Die Grube in ihren Zonenfarben, gedreht in Folienrichtung. Ab hier wird in Metern gezeichnet, b nach oben.
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(cx, cy);
  ctx.scale(s, -s);
  ctx.rotate(-winkel);
  ctx.translate(-mitte[0], -mitte[1]);
  ctx.save();
  ctx.translate(r.x0, r.y0 + r.ny * r.c);
  ctx.scale(r.c, -r.c);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(grube, 0, 0);
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.lineWidth = 1.6 / s;
  ctx.lineCap = "round";
  ctx.beginPath();
  const k = erg.kontur;
  for (let i = 0; i < k.length; i += 4) {
    ctx.moveTo(k[i], k[i + 1]);
    ctx.lineTo(k[i + 2], k[i + 3]);
  }
  ctx.stroke();
  ctx.restore();

  // Maßlinien mit den Bestellmaßen der Folie.
  ctx.globalAlpha = a;
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.fillStyle = "#fff";
  ctx.lineWidth = 1.2;
  ctx.font = '700 14px ui-rounded, "SF Pro Rounded", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const mass = (x1: number, y1: number, x2: number, y2: number, text: string) => {
    const senkrecht = x1 === x2;
    const tw = ctx.measureText(text).width + 12;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    ctx.beginPath();
    if (senkrecht) {
      ctx.moveTo(x1, y1); ctx.lineTo(x1, my - tw / 2);
      ctx.moveTo(x1, my + tw / 2); ctx.lineTo(x2, y2);
      ctx.moveTo(x1 - 5, y1); ctx.lineTo(x1 + 5, y1);
      ctx.moveTo(x2 - 5, y2); ctx.lineTo(x2 + 5, y2);
    } else {
      ctx.moveTo(x1, y1); ctx.lineTo(mx - tw / 2, y1);
      ctx.moveTo(mx + tw / 2, y1); ctx.lineTo(x2, y2);
      ctx.moveTo(x1, y1 - 5); ctx.lineTo(x1, y1 + 5);
      ctx.moveTo(x2, y2 - 5); ctx.lineTo(x2, y2 + 5);
    }
    ctx.stroke();
    ctx.save();
    ctx.translate(mx, my);
    if (senkrecht) ctx.rotate(-Math.PI / 2);
    ctx.fillText(text, 0, 1);
    ctx.restore();
  };
  mass(x0, y0 + h + 18, x0 + w, y0 + h + 18, `${komma(erg.folie.laenge)} m`);
  mass(x0 - 18, y0, x0 - 18, y0 + h, `${komma(erg.folie.breite)} m`);
  ctx.globalAlpha = 1;
}
