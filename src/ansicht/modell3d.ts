import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { zoneVon } from "../kern/auswertung";
import type { Ergebnis, Netz, Raster, Zone } from "../kern/typen";

const ERDE = new THREE.Color("#c8b48f");
const UEBER = new THREE.Color("#a8a29e");

/**
 * Kachelbare Wellen als Normalenbild: Summe aus Sinuswellen mit ganzzahligen Wellenzahlen.
 * Damit glitzert die Wasserfläche im Licht, ohne dass ein Bild geladen werden muss.
 */
function wellenBild(): THREE.DataTexture {
  const n = 128;
  const daten = new Uint8Array(n * n * 4);
  const wellen = [[1, 2, 0, 1], [3, -1, 1.3, 0.6], [-2, 3, 2.1, 0.5], [5, 2, 0.7, 0.3], [-4, -5, 4, 0.25]];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x / n) * 2 * Math.PI, v = (y / n) * 2 * Math.PI;
      let dx = 0, dy = 0;
      for (const [kx, ky, phase, hoehe] of wellen) {
        const c = Math.cos(kx * u + ky * v + phase) * hoehe;
        dx += kx * c;
        dy += ky * c;
      }
      const nx = -dx * 0.1, ny = -dy * 0.1;
      const l = Math.hypot(nx, ny, 1);
      const o = (y * n + x) * 4;
      daten[o] = (nx / l / 2 + 0.5) * 255;
      daten[o + 1] = (ny / l / 2 + 0.5) * 255;
      daten[o + 2] = (1 / l / 2 + 0.5) * 255;
      daten[o + 3] = 255;
    }
  }
  const bild = new THREE.DataTexture(daten, n, n, THREE.RGBAFormat);
  bild.wrapS = bild.wrapT = THREE.RepeatWrapping;
  bild.needsUpdate = true;
  return bild;
}

export type FarbModus = "zonen" | "foto";

/** 3D-Ansicht der Grube: Netz in Zonenfarben oder in den Farben des Farbscans, bewegte Wasserfläche auf Höhe des Wasserspiegels. */
export class Modell3d {
  private renderer: THREE.WebGLRenderer;
  private szene = new THREE.Scene();
  private kamera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
  private steuerung: OrbitControls;
  private mesh: THREE.Mesh | null = null;
  private wasser: THREE.Mesh | null = null;
  private netz: Netz | null = null;
  private rechteck: Ergebnis["rechteck"] | null = null;
  private bezug = 0;
  private modus: FarbModus = "zonen";
  private laeuft = false;
  private wellen = wellenBild();
  private ruhig = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  private zuletzt = 0;
  private beobachter: ResizeObserver;

  constructor(private box: HTMLElement) {
    // Durchsichtig: Den Himmel dahinter malt das Stylesheet, hell und dunkel.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    box.appendChild(this.renderer.domElement);
    this.steuerung = new OrbitControls(this.kamera, this.renderer.domElement);
    this.steuerung.enableDamping = true;
    this.szene.add(new THREE.HemisphereLight("#ffffff", "#6b5b45", 1.6));
    const sonne = new THREE.DirectionalLight("#ffffff", 1.4);
    sonne.position.set(-4, 8, 5);
    this.szene.add(sonne);
    this.beobachter = new ResizeObserver(() => this.groesse());
    this.beobachter.observe(box);
    this.groesse();
    this.laufen(true);
  }

  /** Zeichnen anhalten, solange die Ansicht nicht zu sehen ist (spart Akku). */
  laufen(an: boolean) {
    if (an === this.laeuft) return;
    this.laeuft = an;
    this.renderer.setAnimationLoop(
      an
        ? (zeit: number) => {
            // Die Wellen wandern langsam über das Wasser (nicht bei „Bewegung reduzieren“).
            const dt = Math.min(0.1, (zeit - this.zuletzt) / 1000);
            this.zuletzt = zeit;
            if (!this.ruhig && this.wasser) {
              this.wellen.offset.x += dt * 0.02;
              this.wellen.offset.y += dt * 0.012;
            }
            this.steuerung.update();
            this.renderer.render(this.szene, this.kamera);
          }
        : null,
    );
  }

  /** true, wenn der Scan eigene Farben mitbringt. */
  get hatFoto() {
    return !!this.netz?.farbe;
  }

  /** Zwischen Zonenfarben und Fotofarben wechseln. Wirkt beim nächsten `faerben`. */
  farbModus(m: FarbModus) {
    this.modus = m;
  }

  private groesse() {
    const w = this.box.clientWidth || 600, h = this.box.clientHeight || 400;
    this.renderer.setSize(w, h);
    this.kamera.aspect = w / h;
    this.kamera.updateProjectionMatrix();
  }

  /** Netz übernehmen. Szene: x = a, y = Höhe über Oberkante, z = -b (damit die Draufsicht nicht gespiegelt ist). */
  setzen(netz: Netz) {
    this.netz = netz;
    if (this.mesh) {
      this.szene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    const n = netz.pos.length / 3;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i += 3) {
      pos[i] = netz.pos[i];
      pos[i + 1] = netz.pos[i + 2];
      pos[i + 2] = -netz.pos[i + 1];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setIndex(new THREE.BufferAttribute(netz.idx, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
    this.szene.add(this.mesh);
    const kugel = geo.boundingSphere!;
    this.steuerung.target.copy(kugel.center);
    this.kamera.position.set(kugel.center.x - kugel.radius * 0.6, kugel.center.y + kugel.radius * 1.1, kugel.center.z + kugel.radius * 1.3);
  }

  /** Farben nach Tiefenzone (ab dem Wasserspiegel), Wasserfläche auf Höhe des Wasserspiegels. */
  faerben(r: Raster, erg: Ergebnis, zonen: Zone[], spiegel: number, wasserZeigen: boolean) {
    if (!this.mesh || !this.netz) return;
    const p = this.netz.pos;
    const farben = zonen.map((z) => new THREE.Color(z.farbe));
    const col = this.mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
    const arr = col.array as Float32Array;
    const foto = this.modus === "foto" ? this.netz.farbe : undefined;
    const c = new THREE.Color();
    for (let v = 0; foto && v < p.length / 3; v++) {
      // Die Datei enthält sRGB-Werte, three.js rechnet mit linearem Licht.
      c.setRGB(foto[v * 3] / 255, foto[v * 3 + 1] / 255, foto[v * 3 + 2] / 255, THREE.SRGBColorSpace);
      arr[v * 3] = c.r; arr[v * 3 + 1] = c.g; arr[v * 3 + 2] = c.b;
    }
    for (let v = 0; !foto && v < p.length / 3; v++) {
      const a = p[v * 3], b = p[v * 3 + 1], h = p[v * 3 + 2];
      const i = Math.floor((a - r.x0) / r.c), j = Math.floor((b - r.y0) / r.c);
      const drin = i >= 0 && j >= 0 && i < r.nx && j < r.ny && erg.maske[j * r.nx + i] === 1;
      let f = ERDE;
      if (drin) {
        const z = zoneVon(erg.bezug - h, zonen, spiegel);
        f = z < 0 ? UEBER : farben[z];
      }
      arr[v * 3] = f.r; arr[v * 3 + 1] = f.g; arr[v * 3 + 2] = f.b;
    }
    col.needsUpdate = true;

    if (this.wasser) {
      this.szene.remove(this.wasser);
      this.wasser.geometry.dispose();
      (this.wasser.material as THREE.Material).dispose();
      this.wasser = null;
    }
    this.rechteck = erg.rechteck;
    this.bezug = erg.bezug;
    if (wasserZeigen) this.wasserAuf(erg.bezug - spiegel);
  }

  /** Wasserfläche auf Höhe `h` setzen (auch zum Füllen). Unter dem Gelände verdeckt der Boden das Rechteck. */
  wasserAuf(h: number) {
    if (!this.rechteck) return;
    if (!this.wasser) {
      const { mitte, winkel, laenge, breite } = this.rechteck;
      const geo = new THREE.PlaneGeometry(laenge, breite);
      geo.rotateX(-Math.PI / 2);
      this.wellen.repeat.set(Math.max(1, laenge / 2.5), Math.max(1, breite / 2.5));
      const stoff = new THREE.MeshStandardMaterial({
        color: "#3a8cc6", transparent: true, opacity: 0.44, depthWrite: false, side: THREE.DoubleSide,
        roughness: 0.16, metalness: 0.15, normalMap: this.wellen, normalScale: new THREE.Vector2(0.7, 0.7),
      });
      this.wasser = new THREE.Mesh(geo, stoff);
      this.wasser.position.set(mitte[0], h, -mitte[1]);
      this.wasser.rotation.y = winkel;
      this.szene.add(this.wasser);
    }
    // Mindestens 2 cm unter der Oberkante, sonst flackert das Rechteck an den runden Ecken auf dem Gelände.
    this.wasser.position.y = Math.min(h, this.bezug - 0.02);
  }
}
