import { requireNativeModule } from "expo";

interface GrubeScanNative {
  /** true, wenn das Gerät einen LiDAR-Scanner mit Netz-Erfassung hat. */
  istVerfuegbar(): Promise<boolean>;
  /**
   * Öffnet den Live-Scan. `farbe`: Farben aus dem Kamerabild mit aufnehmen. `rand` (Randzugabe) und `spiegel`
   * (Wasserspiegel unter der Oberkante) in Metern, für die Werte während des Scans.
   * Liefert das Netz als OBJ-Text (Meter, Y oben, mit Farbe als „v x y z r g b“), oder null, wenn abgebrochen wurde.
   */
  scannen(farbe: boolean, rand: number, spiegel: number): Promise<string | null>;
}

export default requireNativeModule<GrubeScanNative>("GrubeScan");
