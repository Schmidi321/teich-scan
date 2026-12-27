import type { RohNetz } from "./kern/netz";

/**
 * Letzte Scans im Gerät aufbewahren (IndexedDB), damit ein Scan nach dem Schließen nicht weg ist.
 * Zwei Lager: „kopf“ mit Name und Datum für die Liste, „netz“ mit den großen Daten.
 */
export interface ScanKopf {
  id: number;
  name: string;
  datum: number;
  /** Kurzes Ergebnis für die Liste, z. B. „Folie 10,33 × 7,82 m“. */
  kurz: string;
  farbig: boolean;
}

const DB = "teich-scan";
const MAX = 12;

function oeffnen(): Promise<IDBDatabase> {
  return new Promise((ja, nein) => {
    const a = indexedDB.open(DB, 1);
    a.onupgradeneeded = () => {
      a.result.createObjectStore("kopf", { keyPath: "id", autoIncrement: true });
      a.result.createObjectStore("netz");
    };
    a.onsuccess = () => ja(a.result);
    a.onerror = () => nein(a.error);
  });
}

const fertig = (t: IDBTransaction) =>
  new Promise<void>((ja, nein) => {
    t.oncomplete = () => ja();
    t.onerror = () => nein(t.error);
    t.onabort = () => nein(t.error);
  });
const holen = <T>(a: IDBRequest<T>) =>
  new Promise<T>((ja, nein) => {
    a.onsuccess = () => ja(a.result);
    a.onerror = () => nein(a.error);
  });

export async function scanListe(): Promise<ScanKopf[]> {
  const db = await oeffnen();
  try {
    const alle = await holen(db.transaction("kopf").objectStore("kopf").getAll() as IDBRequest<ScanKopf[]>);
    return alle.sort((a, b) => b.datum - a.datum);
  } finally {
    db.close();
  }
}

/** Scan ablegen. Gibt die Nummer zurück. Die ältesten über 12 fallen weg. */
export async function scanSichern(netz: RohNetz, name: string): Promise<number> {
  const db = await oeffnen();
  try {
    const t = db.transaction(["kopf", "netz"], "readwrite");
    const kopf = { name: name.slice(0, 80), datum: Date.now(), kurz: "", farbig: !!netz.farbe };
    const id = (await holen(t.objectStore("kopf").add(kopf))) as number;
    t.objectStore("netz").put({ pos: netz.pos, idx: netz.idx, farbe: netz.farbe }, id);
    const alle = await holen(t.objectStore("kopf").getAll() as IDBRequest<ScanKopf[]>);
    for (const alt of alle.sort((a, b) => b.datum - a.datum).slice(MAX)) {
      t.objectStore("kopf").delete(alt.id);
      t.objectStore("netz").delete(alt.id);
    }
    await fertig(t);
    return id;
  } finally {
    db.close();
  }
}

export async function scanKurz(id: number, kurz: string) {
  const db = await oeffnen();
  try {
    const t = db.transaction("kopf", "readwrite");
    const kopf = await holen(t.objectStore("kopf").get(id) as IDBRequest<ScanKopf | undefined>);
    if (kopf) t.objectStore("kopf").put({ ...kopf, kurz: kurz.slice(0, 80) });
    await fertig(t);
  } finally {
    db.close();
  }
}

/** Scan umbenennen. Leere Namen werden nicht übernommen. */
export async function scanName(id: number, name: string) {
  const neu = name.trim().slice(0, 80);
  if (!neu) return;
  const db = await oeffnen();
  try {
    const t = db.transaction("kopf", "readwrite");
    const kopf = await holen(t.objectStore("kopf").get(id) as IDBRequest<ScanKopf | undefined>);
    if (kopf) t.objectStore("kopf").put({ ...kopf, name: neu });
    await fertig(t);
  } finally {
    db.close();
  }
}

export async function scanLaden(id: number): Promise<{ netz: RohNetz; name: string } | null> {
  const db = await oeffnen();
  try {
    const t = db.transaction(["kopf", "netz"]);
    const kopf = await holen(t.objectStore("kopf").get(id) as IDBRequest<ScanKopf | undefined>);
    const n = await holen(t.objectStore("netz").get(id) as IDBRequest<RohNetz | undefined>);
    if (!kopf || !n || !(n.pos instanceof Float32Array) || !(n.idx instanceof Uint32Array)) return null;
    const farbe = n.farbe instanceof Uint8Array && n.farbe.length === n.pos.length ? n.farbe : undefined;
    return { netz: { pos: n.pos, idx: n.idx, farbe }, name: kopf.name };
  } finally {
    db.close();
  }
}

export async function scanLoeschen(id: number) {
  const db = await oeffnen();
  try {
    const t = db.transaction(["kopf", "netz"], "readwrite");
    t.objectStore("kopf").delete(id);
    t.objectStore("netz").delete(id);
    await fertig(t);
  } finally {
    db.close();
  }
}
