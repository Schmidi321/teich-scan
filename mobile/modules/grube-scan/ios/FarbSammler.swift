import ARKit
import CoreVideo

/// Sammelt während des Scans Farben aus dem Kamerabild: je 4-cm-Würfel im Raum eine Farbe.
/// Das LiDAR-Netz selbst hat keine Farbe. Jeder Netzpunkt, der gerade im Bild zu sehen ist, bekommt die Farbe seines Bildpunkts.
/// Wird nur von der Rechen-Warteschlange des Scans benutzt, deshalb ohne Sperre.
final class FarbSammler {
  private static let zelle: Float = 0.04
  /// Je Würfel: Rot, Grün, Blau (je 8 Bit) und die Entfernung der Aufnahme in 2,5-cm-Schritten. Die nähere Aufnahme gewinnt.
  private var farben: [Int64: UInt32] = [:]

  private static func schluessel(_ p: SIMD3<Float>) -> Int64? {
    guard p.x.isFinite, p.y.isFinite, p.z.isFinite, abs(p.x) < 5000, abs(p.y) < 5000, abs(p.z) < 5000 else { return nil }
    let x = Int64((p.x / zelle).rounded(.down)) & 0x1F_FFFF
    let y = Int64((p.y / zelle).rounded(.down)) & 0x1F_FFFF
    let z = Int64((p.z / zelle).rounded(.down)) & 0x1F_FFFF
    return (x << 42) | (y << 21) | z
  }

  private static func byte(_ x: Float) -> UInt32 {
    UInt32(Swift.max(0, Swift.min(255, x)))
  }

  private static func auspacken(_ f: UInt32) -> SIMD3<Float> {
    SIMD3<Float>(Float(f & 0xFF), Float((f >> 8) & 0xFF), Float((f >> 16) & 0xFF)) / 255
  }

  /// Färbt alle Netzpunkte, die in diesem Kamerabild zu sehen sind.
  /// `tiefenbild` ist das Tiefenbild des LiDAR zum selben Bild: damit fallen Punkte weg, die hinter etwas anderem liegen.
  func aufnehmen(bild: CVPixelBuffer, tiefenbild: CVPixelBuffer?, kamera: ARCamera, anker: [ARMeshAnchor]) {
    let format = CVPixelBufferGetPixelFormatType(bild)
    let voll = format == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    guard voll || format == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, CVPixelBufferGetPlaneCount(bild) == 2 else { return }
    guard CVPixelBufferLockBaseAddress(bild, .readOnly) == kCVReturnSuccess else { return }
    defer { CVPixelBufferUnlockBaseAddress(bild, .readOnly) }
    guard let yBasis = CVPixelBufferGetBaseAddressOfPlane(bild, 0), let cBasis = CVPixelBufferGetBaseAddressOfPlane(bild, 1) else { return }
    let breite = CVPixelBufferGetWidthOfPlane(bild, 0), hoehe = CVPixelBufferGetHeightOfPlane(bild, 0)
    let cBreite = CVPixelBufferGetWidthOfPlane(bild, 1), cHoehe = CVPixelBufferGetHeightOfPlane(bild, 1)
    let yZeile = CVPixelBufferGetBytesPerRowOfPlane(bild, 0), cZeile = CVPixelBufferGetBytesPerRowOfPlane(bild, 1)
    guard breite > 8, hoehe > 8, cBreite > 2, cHoehe > 2 else { return }

    var tBasis: UnsafeMutableRawPointer?
    var tBreite = 0, tHoehe = 0, tZeile = 0
    var tiefeGesperrt = false
    if let t = tiefenbild, CVPixelBufferGetPixelFormatType(t) == kCVPixelFormatType_DepthFloat32,
       CVPixelBufferLockBaseAddress(t, .readOnly) == kCVReturnSuccess {
      tiefeGesperrt = true
      tBreite = CVPixelBufferGetWidth(t)
      tHoehe = CVPixelBufferGetHeight(t)
      tZeile = CVPixelBufferGetBytesPerRow(t)
      if tBreite > 0, tHoehe > 0 { tBasis = CVPixelBufferGetBaseAddress(t) }
    }
    defer { if tiefeGesperrt, let t = tiefenbild { CVPixelBufferUnlockBaseAddress(t, .readOnly) } }

    let groesse = CGSize(width: breite, height: hoehe)
    let zurKamera = kamera.transform.inverse
    for a in anker {
      let n = a.geometry.vertices.count
      for i in 0..<n {
        let p = weltPunkt(a, i)
        // Die Kamera schaut entlang -Z: Abstand vor der Kamera in Metern.
        let c = zurKamera * SIMD4<Float>(p.x, p.y, p.z, 1)
        let tiefe = -c.z
        guard tiefe > 0.25, tiefe < 4.5 else { continue }
        // Das Kamerabild liegt immer quer (wie im Querformat mit dem Anschluss rechts), egal wie das iPhone gehalten wird.
        let b = kamera.projectPoint(p, orientation: .landscapeRight, viewportSize: groesse)
        guard b.x.isFinite, b.y.isFinite, b.x >= 1, b.y >= 1, b.x < CGFloat(breite - 1), b.y < CGFloat(hoehe - 1) else { continue }
        let u = Int(b.x), v = Int(b.y)
        if let tBasis {
          let tu = Swift.min(tBreite - 1, u * tBreite / breite), tv = Swift.min(tHoehe - 1, v * tHoehe / hoehe)
          let gemessen = tBasis.load(fromByteOffset: tv * tZeile + tu * MemoryLayout<Float32>.size, as: Float32.self)
          // Misst das LiDAR an dieser Bildstelle deutlich näher, liegt der Punkt hinter etwas anderem.
          if gemessen.isFinite, gemessen > 0, tiefe - gemessen > 0.12 { continue }
        }
        guard let k = Self.schluessel(p) else { continue }
        let schritt = UInt32(Swift.min(255, tiefe / 0.025))
        if let alt = farben[k], (alt >> 24) <= schritt { continue }

        var hell = Float(yBasis.load(fromByteOffset: v * yZeile + u, as: UInt8.self))
        let cu = Swift.min(cBreite - 1, u / 2), cv = Swift.min(cHoehe - 1, v / 2)
        var cb = Float(cBasis.load(fromByteOffset: cv * cZeile + cu * 2, as: UInt8.self)) - 128
        var cr = Float(cBasis.load(fromByteOffset: cv * cZeile + cu * 2 + 1, as: UInt8.self)) - 128
        if !voll {
          hell = (hell - 16) * 255 / 219
          cb *= 255 / 224
          cr *= 255 / 224
        }
        let r = hell + 1.402 * cr
        let g = hell - 0.344136 * cb - 0.714136 * cr
        let blau = hell + 1.772 * cb
        farben[k] = Self.byte(r) | (Self.byte(g) << 8) | (Self.byte(blau) << 16) | (schritt << 24)
      }
    }
  }

  /// Farbe eines Netzpunkts (0 bis 1). Fehlt sie im eigenen Würfel, zählt der Mittelwert der nächsten Nachbarn.
  func farbe(_ p: SIMD3<Float>) -> SIMD3<Float>? {
    if let k = Self.schluessel(p), let f = farben[k] { return Self.auspacken(f) }
    for weite in 1...2 {
      var summe = SIMD3<Float>(repeating: 0)
      var anzahl: Float = 0
      for dx in -weite...weite {
        for dy in -weite...weite {
          for dz in -weite...weite where Swift.max(abs(dx), abs(dy), abs(dz)) == weite {
            let q = p + SIMD3<Float>(Float(dx), Float(dy), Float(dz)) * Self.zelle
            if let k = Self.schluessel(q), let f = farben[k] {
              summe += Self.auspacken(f)
              anzahl += 1
            }
          }
        }
      }
      if anzahl > 0 { return summe / anzahl }
    }
    return nil
  }
}
