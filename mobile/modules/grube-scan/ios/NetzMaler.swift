import ARKit
import SceneKit
import UIKit

/// Ein Punkt des LiDAR-Netzes in Weltkoordinaten (Meter, Y oben).
@inline(__always)
func weltPunkt(_ anker: ARMeshAnchor, _ i: Int) -> SIMD3<Float> {
  let v = anker.geometry.vertices
  let basis = v.buffer.contents()
  let o = v.offset + v.stride * i
  let p = SIMD4<Float>(
    basis.load(fromByteOffset: o, as: Float.self),
    basis.load(fromByteOffset: o + 4, as: Float.self),
    basis.load(fromByteOffset: o + 8, as: Float.self),
    1)
  let w = anker.transform * p
  return SIMD3<Float>(w.x, w.y, w.z)
}

/// Farben wie die NaturaGart-Zonen im Teichplaner. `t` = Tiefe unter der Oberkante, `spiegel` = Wasserspiegel unter der Oberkante.
func zonenFarbe(_ t: Float?, spiegel: Float) -> SIMD4<Float> {
  guard let t else { return SIMD4(0.92, 0.92, 0.92, 1) }
  if t < 0.03 { return SIMD4(0.84, 0.76, 0.60, 1) }             // Gelände
  if t < spiegel { return SIMD4(0.85, 0.91, 0.69, 1) }          // Uferrand
  if t < spiegel + 0.2 { return SIMD4(0.66, 0.82, 0.56, 1) }    // Sumpfzone
  if t < spiegel + 0.5 { return SIMD4(0.50, 0.76, 0.69, 1) }    // Flachwasserzone
  if t < spiegel + 1.0 { return SIMD4(0.42, 0.65, 0.78, 1) }    // Seerosenzone
  return SIMD4(0.29, 0.49, 0.65, 1)                             // Tiefzone
}

/// Zeichnet das LiDAR-Netz live, gefärbt nach Tiefe unter der Oberkante. Läuft auf dem SceneKit-Renderthread,
/// deshalb eigene Klasse ohne Bezug zur Oberfläche und mit Sperre für die geteilten Werte.
final class NetzMaler: NSObject, ARSCNViewDelegate {
  private let sperre = NSLock()
  private var bezugWert: Float?
  private var bezugGemalt: Float?
  /// Wasserspiegel unter der Oberkante (m). Wird vor dem Start des Scans gesetzt und danach nicht mehr geändert.
  var spiegel: Float = 0.1
  private var knoten: [UUID: (SCNNode, ARMeshAnchor)] = [:]

  private static let stoff: SCNMaterial = {
    let m = SCNMaterial()
    m.lightingModel = .constant
    m.diffuse.contents = UIColor.white
    m.isDoubleSided = true
    m.transparency = 0.82
    return m
  }()

  /// Höhe der Oberkante (Welt-Y). Nil, solange noch zu wenig gescannt ist.
  var bezug: Float? {
    get { sperre.lock(); defer { sperre.unlock() }; return bezugWert }
    set { sperre.lock(); bezugWert = newValue; sperre.unlock() }
  }

  private func merken(_ anker: ARMeshAnchor, _ node: SCNNode) {
    sperre.lock()
    knoten[anker.identifier] = (node, anker)
    sperre.unlock()
  }

  func renderer(_ renderer: SCNSceneRenderer, nodeFor anchor: ARAnchor) -> SCNNode? {
    guard let netz = anchor as? ARMeshAnchor else { return nil }
    let node = SCNNode(geometry: Self.geometrie(netz, bezug: bezug, spiegel: spiegel))
    merken(netz, node)
    return node
  }

  func renderer(_ renderer: SCNSceneRenderer, didUpdate node: SCNNode, for anchor: ARAnchor) {
    guard let netz = anchor as? ARMeshAnchor else { return }
    node.geometry = Self.geometrie(netz, bezug: bezug, spiegel: spiegel)
    merken(netz, node)
  }

  func renderer(_ renderer: SCNSceneRenderer, didRemove node: SCNNode, for anchor: ARAnchor) {
    sperre.lock()
    knoten[anchor.identifier] = nil
    sperre.unlock()
  }

  /// Hat sich die Oberkante um mehr als 2 cm verschoben, alle Teile neu einfärben.
  func renderer(_ renderer: SCNSceneRenderer, updateAtTime time: TimeInterval) {
    sperre.lock()
    var neu: [(SCNNode, ARMeshAnchor)] = []
    let b = bezugWert
    if let b, abs((bezugGemalt ?? .infinity) - b) > 0.02 {
      bezugGemalt = b
      neu = Array(knoten.values)
    }
    sperre.unlock()
    for (node, netz) in neu { node.geometry = Self.geometrie(netz, bezug: b, spiegel: spiegel) }
  }

  /// Netz eines Ankers in Ankerkoordinaten, Farben nach Welthöhe.
  static func geometrie(_ anker: ARMeshAnchor, bezug: Float?, spiegel: Float) -> SCNGeometry {
    let g = anker.geometry
    let v = g.vertices
    let n = v.count
    let basis = v.buffer.contents()
    var punkte = [SCNVector3](repeating: SCNVector3Zero, count: n)
    var farben = [SIMD4<Float>](repeating: .zero, count: n)
    let m = anker.transform
    for i in 0..<n {
      let o = v.offset + v.stride * i
      let x = basis.load(fromByteOffset: o, as: Float.self)
      let y = basis.load(fromByteOffset: o + 4, as: Float.self)
      let z = basis.load(fromByteOffset: o + 8, as: Float.self)
      punkte[i] = SCNVector3(x, y, z)
      let weltY = m.columns.0.y * x + m.columns.1.y * y + m.columns.2.y * z + m.columns.3.y
      farben[i] = zonenFarbe(bezug.map { $0 - weltY }, spiegel: spiegel)
    }
    let f = g.faces
    let indizes = Data(bytes: f.buffer.contents(), count: f.count * f.indexCountPerPrimitive * f.bytesPerIndex)
    let element = SCNGeometryElement(data: indizes, primitiveType: .triangles, primitiveCount: f.count, bytesPerIndex: f.bytesPerIndex)
    let farbDaten = farben.withUnsafeBytes { Data($0) }
    let farbQuelle = SCNGeometrySource(
      data: farbDaten, semantic: .color, vectorCount: n, usesFloatComponents: true,
      componentsPerVector: 4, bytesPerComponent: MemoryLayout<Float>.size, dataOffset: 0, dataStride: MemoryLayout<SIMD4<Float>>.stride)
    let geo = SCNGeometry(sources: [SCNGeometrySource(vertices: punkte), farbQuelle], elements: [element])
    geo.firstMaterial = stoff
    return geo
  }
}
