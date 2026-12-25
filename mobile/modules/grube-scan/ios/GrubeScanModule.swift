import ARKit
import ExpoModulesCore
import UIKit

public class GrubeScanModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GrubeScan")

    AsyncFunction("istVerfuegbar") { () -> Bool in
      MainActor.assumeIsolated { ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) }
    }.runOnQueue(.main)

    // farbe: Farben aus dem Kamerabild mit aufnehmen. rand und spiegel (Meter) nur für die Anzeige während des Scans.
    AsyncFunction("scannen") { (farbe: Bool, rand: Double, spiegel: Double, promise: Promise) in
      MainActor.assumeIsolated {
        guard ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) else {
          promise.reject("KEIN_LIDAR", "Dieses Gerät hat keinen LiDAR-Scanner.")
          return
        }
        guard let oben = self.appContext?.utilities?.currentViewController(), !(oben is GrubeScanController) else {
          promise.reject("KEIN_FENSTER", "Der Scan konnte nicht geöffnet werden.")
          return
        }
        let scan = GrubeScanController()
        // Werte von außen auf einen sinnvollen Bereich begrenzen.
        scan.wunsch = ScanWunsch(
          farbe: farbe,
          rand: Float(Swift.min(2, Swift.max(0, rand.isFinite ? rand : 0.5))),
          spiegel: Float(Swift.min(0.5, Swift.max(0, spiegel.isFinite ? spiegel : 0.1))))
        scan.modalPresentationStyle = .fullScreen
        scan.fertig = { [weak scan] obj, fehler in
          scan?.dismiss(animated: true)
          if let fehler {
            promise.reject("SCAN_FEHLER", fehler)
          } else if let obj {
            promise.resolve(obj)
          } else {
            // Abgebrochen: JS bekommt null/undefined.
            promise.resolve()
          }
        }
        oben.present(scan, animated: true)
      }
    }.runOnQueue(.main)
  }
}
