import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { MAX_PUNKTE, objLesen, type RohNetz } from "./kern/netz";

/** Größere Dateien lehnt das Werkzeug ab, bevor der Speicher knapp wird. */
const MAX_BYTES = 400 * 1024 * 1024;

const NUR_PUNKTE =
  "Die Datei enthält nur Punkte, kein Netz. Bitte in der Scanner-App als Netz (Mesh) exportieren, am besten als OBJ.";

function ausGeometrie(geo: THREE.BufferGeometry, matrix?: THREE.Matrix4): RohNetz {
  const attr = geo.getAttribute("position");
  if (!attr) throw new Error(NUR_PUNKTE);
  const pos = new Float32Array(attr.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < attr.count; i++) {
    v.fromBufferAttribute(attr, i);
    if (matrix) v.applyMatrix4(matrix);
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
  }
  let farbe: Uint8Array | undefined;
  const c = geo.getAttribute("color");
  if (c && c.count === attr.count) {
    farbe = new Uint8Array(attr.count * 3);
    // three.js rechnet Punktfarben beim Laden in lineares Licht um: zurück nach sRGB, wie sie in der Datei standen.
    const f = new THREE.Color();
    for (let i = 0; i < attr.count; i++) {
      f.fromBufferAttribute(c as THREE.BufferAttribute, i).convertLinearToSRGB();
      farbe[i * 3] = Math.round(Math.min(1, Math.max(0, f.r)) * 255);
      farbe[i * 3 + 1] = Math.round(Math.min(1, Math.max(0, f.g)) * 255);
      farbe[i * 3 + 2] = Math.round(Math.min(1, Math.max(0, f.b)) * 255);
    }
  }
  let idx: Uint32Array;
  if (geo.index) idx = Uint32Array.from(geo.index.array as ArrayLike<number>);
  else if (attr.count >= 3 && attr.count % 3 === 0 && !(geo as { isPoints?: boolean }).isPoints) idx = Uint32Array.from({ length: attr.count }, (_, i) => i);
  else throw new Error(NUR_PUNKTE);
  return { pos, idx, farbe };
}

function zusammenfuegen(teile: RohNetz[]): RohNetz {
  let np = 0, ni = 0;
  for (const t of teile) { np += t.pos.length; ni += t.idx.length; }
  const pos = new Float32Array(np);
  const idx = new Uint32Array(ni);
  // Farbe nur, wenn jedes Teil eine hat.
  const farbe = teile.length > 0 && teile.every((t) => t.farbe) ? new Uint8Array(np) : undefined;
  let op = 0, oi = 0;
  for (const t of teile) {
    pos.set(t.pos, op);
    if (farbe && t.farbe) farbe.set(t.farbe, op);
    for (let i = 0; i < t.idx.length; i++) idx[oi + i] = t.idx[i] + op / 3;
    op += t.pos.length;
    oi += t.idx.length;
  }
  return { pos, idx, farbe };
}

/** Datei lesen: OBJ, PLY (mit Flächen) oder GLB/glTF. */
export async function dateiLesen(datei: File): Promise<RohNetz> {
  const name = datei.name.toLowerCase();
  if (datei.size > MAX_BYTES) throw new Error("Die Datei ist größer als 400 MB. Bitte in der Scanner-App mit geringerer Auflösung exportieren.");
  let netz: RohNetz;
  if (name.endsWith(".obj")) {
    netz = objLesen(await datei.text());
  } else if (name.endsWith(".ply")) {
    const geo = new PLYLoader().parse(await datei.arrayBuffer());
    if (!geo.index) throw new Error(NUR_PUNKTE);
    netz = ausGeometrie(geo);
  } else if (name.endsWith(".glb") || name.endsWith(".gltf")) {
    // Eine glTF-Datei kann auf Adressen im Netz verweisen. Geladen wird nur, was in der Datei selbst steckt.
    const nurEingebettet = new THREE.LoadingManager();
    nurEingebettet.setURLModifier((url) => (/^(data:|blob:)/i.test(url) ? url : "data:,"));
    const gltf = await new GLTFLoader(nurEingebettet).parseAsync(await datei.arrayBuffer(), "");
    gltf.scene.updateMatrixWorld(true);
    const teile: RohNetz[] = [];
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) teile.push(ausGeometrie(m.geometry, m.matrixWorld));
    });
    netz = zusammenfuegen(teile);
  } else if (name.endsWith(".zip")) {
    throw new Error("Bitte die ZIP-Datei erst entpacken und dann die .obj-Datei daraus wählen.");
  } else {
    throw new Error("Dieses Format kenne ich nicht. Möglich sind OBJ, PLY und GLB.");
  }
  if (netz.idx.length < 3) throw new Error(NUR_PUNKTE);
  if (netz.pos.length / 3 > MAX_PUNKTE) throw new Error("Der Scan hat mehr als 6 Millionen Punkte. Bitte in der Scanner-App mit geringerer Auflösung exportieren.");
  return netz;
}
