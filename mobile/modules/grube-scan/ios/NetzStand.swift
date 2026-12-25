import ARKit
import Foundation

/// Zwischenstand während des Scans: Oberkante, Tiefe, Flächen, Wassermenge und eine erste Schätzung der Folie.
/// Rechnet auf einem 10-cm-Raster der Draufsicht. Die genaue Rechnung macht danach das Werkzeug.
struct NetzStand {
  /// Höhe der Oberkante (Welt-Y).
  var bezug: Float
  /// Größte Tiefe unter der Oberkante (m).
  var tiefe: Float
  /// Fläche der Grube in der Draufsicht (m²).
  var grube: Float
  /// Gescannte Fläche insgesamt (m²).
  var erfasst: Float
  /// Wasseroberfläche (m²) und Wassermenge (m³) bis zum Wasserspiegel.
  var wasserflaeche: Float
  var volumen: Float
  /// Folie nach der Faustformel: Länge und Breite der Grube + 2 × Tiefe + 2 × Rand (m).
  var folie: SIMD2<Float>
  /// Ausdehnung der Grube in der Draufsicht (Welt-X und -Z).
  var von: SIMD2<Float>
  var bis: SIMD2<Float>

  static func messen(_ anker: [ARMeshAnchor], spiegel: Float, rand: Float) -> NetzStand? {
    let zelle: Float = 0.1
    var hoch: [Int64: Float] = [:]
    for a in anker {
      let n = a.geometry.vertices.count
      var i = 0
      while i < n {
        let p = weltPunkt(a, i)
        i += 2
        // Nur brauchbare Punkte: sonst scheitert die Umrechnung in Rasterzellen.
        guard p.x.isFinite, p.y.isFinite, p.z.isFinite, abs(p.x) < 5000, abs(p.z) < 5000 else { continue }
        let ix = Int64(Int32(clamping: Int((p.x / zelle).rounded(.down))))
        let iz = Int64(Int32(clamping: Int((p.z / zelle).rounded(.down))))
        let k = (ix << 32) | (iz & 0xFFFF_FFFF)
        if let alt = hoch[k] { if p.y > alt { hoch[k] = p.y } } else { hoch[k] = p.y }
      }
    }
    guard hoch.count >= 50 else { return nil }
    let werte = hoch.values.sorted()
    // Das Gelände rund um die Grube ist der größte ebene Teil: Oberkante = 75-%-Wert der Zellenhöhen.
    let bezug = werte[Int(Float(werte.count - 1) * 0.75)]
    let unten = werte[Int(Float(werte.count - 1) * 0.02)]
    let tiefe = Swift.max(0, bezug - unten)
    let flaeche = zelle * zelle

    var anzahl = 0, nass = 0
    var volumen: Float = 0
    var lo = SIMD2<Float>(.infinity, .infinity), hi = SIMD2<Float>(-.infinity, -.infinity)
    // Für Länge und Breite zählen nur deutlich tiefe Zellen, sonst verfälschen Dellen im Rasen die Schätzung.
    var kern: [SIMD2<Float>] = []
    for (k, h) in hoch where bezug - h > 0.03 {
      anzahl += 1
      let x = Float(Int32(truncatingIfNeeded: k >> 32)) * zelle
      let z = Float(Int32(truncatingIfNeeded: k)) * zelle
      lo = pointwiseMin(lo, SIMD2(x, z))
      hi = pointwiseMax(hi, SIMD2(x + zelle, z + zelle))
      let wasser = bezug - h - spiegel
      if wasser > 0 {
        nass += 1
        volumen += wasser * flaeche
      }
      if bezug - h > 0.08 { kern.append(SIMD2(x + zelle / 2, z + zelle / 2)) }
    }

    var folie = SIMD2<Float>(0, 0)
    if kern.count >= 20 {
      var mitte = SIMD2<Float>(0, 0)
      for q in kern { mitte += q }
      mitte /= Float(kern.count)
      var sxx: Float = 0, szz: Float = 0, sxz: Float = 0
      for q in kern {
        let d = q - mitte
        sxx += d.x * d.x
        szz += d.y * d.y
        sxz += d.x * d.y
      }
      // Hauptrichtung der Grube, damit eine schräg liegende Grube nicht zu groß geschätzt wird.
      let winkel = 0.5 * atan2(2 * sxz, sxx - szz)
      let u = SIMD2<Float>(cos(winkel), sin(winkel)), w = SIMD2<Float>(-sin(winkel), cos(winkel))
      var entlang: [Float] = [], quer: [Float] = []
      entlang.reserveCapacity(kern.count)
      quer.reserveCapacity(kern.count)
      for q in kern {
        let d = q - mitte
        entlang.append(d.x * u.x + d.y * u.y)
        quer.append(d.x * w.x + d.y * w.y)
      }
      entlang.sort()
      quer.sort()
      // 1-%- bis 99-%-Wert: einzelne Ausreißer zählen nicht mit.
      let a = Int(Float(kern.count - 1) * 0.01), b = Int(Float(kern.count - 1) * 0.99)
      let laenge = entlang[b] - entlang[a] + zelle, breite = quer[b] - quer[a] + zelle
      let dazu = 2 * tiefe + 2 * rand
      folie = SIMD2(Swift.max(laenge, breite) + dazu, Swift.min(laenge, breite) + dazu)
    }

    return NetzStand(bezug: bezug, tiefe: tiefe, grube: Float(anzahl) * flaeche, erfasst: Float(hoch.count) * flaeche,
                     wasserflaeche: Float(nass) * flaeche, volumen: volumen, folie: folie, von: lo, bis: hi)
  }
}

/// Alle Netzteile als eine OBJ-Datei (Meter, Y oben), wie sie das Werkzeug liest. Mit Farbsammler als „v x y z r g b“.
enum ObjExport {
  static func text(_ anker: [ARMeshAnchor], farben: FarbSammler?) -> String {
    var zeilen: [String] = ["# Teich-Scan, LiDAR-Netz, Meter, Y oben"]
    var basis = 1
    for a in anker {
      let n = a.geometry.vertices.count
      zeilen.reserveCapacity(zeilen.count + n + a.geometry.faces.count)
      for i in 0..<n {
        let p = weltPunkt(a, i)
        if let farben {
          // Nie gesehene Stellen bleiben mittelgrau.
          let f = farben.farbe(p) ?? SIMD3<Float>(0.5, 0.5, 0.5)
          zeilen.append(String(format: "v %.4f %.4f %.4f %.3f %.3f %.3f", p.x, p.y, p.z, f.x, f.y, f.z))
        } else {
          zeilen.append(String(format: "v %.4f %.4f %.4f", p.x, p.y, p.z))
        }
      }
      let f = a.geometry.faces
      let fp = f.buffer.contents()
      let breite = f.bytesPerIndex
      func index(_ j: Int) -> Int {
        breite == 4 ? Int(fp.load(fromByteOffset: j * 4, as: UInt32.self)) : Int(fp.load(fromByteOffset: j * 2, as: UInt16.self))
      }
      for t in 0..<f.count {
        let j = t * f.indexCountPerPrimitive
        zeilen.append("f \(index(j) + basis) \(index(j + 1) + basis) \(index(j + 2) + basis)")
      }
      basis += n
    }
    return zeilen.joined(separator: "\n")
  }

  /// Legt den Scan zusätzlich in „Dateien › Auf meinem iPhone › Teich-Scan“ ab, damit er nicht verloren geht.
  static func sichern(_ text: String) {
    guard let ordner = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
    let format = DateFormatter()
    format.locale = Locale(identifier: "en_US_POSIX")
    format.dateFormat = "yyyy-MM-dd-HHmmss"
    let datei = ordner.appendingPathComponent("grube-\(format.string(from: Date())).obj")
    try? text.write(to: datei, atomically: true, encoding: .utf8)
  }
}
