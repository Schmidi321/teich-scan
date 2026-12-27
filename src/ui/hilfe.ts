import { $ } from "./hilfen";

/** Hilfe-Blatt: öffnen, schließen und sagen, was dieses Gerät kann. */
export function hilfeEinrichten(einfuehrungZeigen: () => void) {
  const blatt = $<HTMLDialogElement>("hilfe");
  $("hilfe-auf").addEventListener("click", () => {
    blatt.showModal();
    blatt.querySelector(".blatt-inhalt")?.scrollTo(0, 0);
  });
  $("hilfe-zu").addEventListener("click", () => blatt.close());
  // Tippen neben das Blatt schließt es.
  blatt.addEventListener("click", (ev) => {
    if (ev.target === blatt) blatt.close();
  });

  $("einf-nochmal").addEventListener("click", () => {
    blatt.close();
    einfuehrungZeigen();
  });

  // In der iPhone-App weiß die Hülle, ob das Gerät einen LiDAR-Scanner hat.
  const app = window.teichApp;
  if (!app) return;
  const stand = $("geraet-stand");
  stand.classList.toggle("ja", app.lidar);
  stand.textContent = app.lidar
    ? "Dieses Gerät hat einen LiDAR-Scanner und kann scannen."
    : "Dieses Gerät hat keinen LiDAR-Scanner. Scan-Dateien lassen sich trotzdem laden.";
  $("hilfe-scan").textContent = app.lidar
    ? "Unter „Scan“ auf „Grube jetzt scannen“ tippen und einmal langsam um die Grube gehen. Die Zahlen laufen dabei schon mit."
    : "Auf einem Gerät mit LiDAR scannen, als OBJ exportieren und die Datei hier unter „Scan“ laden.";
}
