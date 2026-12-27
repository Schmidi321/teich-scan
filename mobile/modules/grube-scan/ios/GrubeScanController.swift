import ARKit
import AVFoundation
import SceneKit
import UIKit

/// Was die Oberfläche für diesen Scan vorgibt.
struct ScanWunsch {
  /// Farben aus dem Kamerabild mit aufnehmen.
  var farbe = true
  /// Randzugabe der Folie je Seite (m), für die Schätzung während des Scans.
  var rand: Float = 0.5
  /// Wasserspiegel unter der Oberkante (m).
  var spiegel: Float = 0.1
}

/// Große Zahl mit kleiner Bezeichnung darunter. Für VoiceOver ein Element, z. B. „Wassertiefe, 1,10 m“.
final class ZahlFeld: UIView {
  private let wert = UILabel()

  init(titel: String, groesse: CGFloat) {
    super.init(frame: .zero)
    wert.font = Self.rund(groesse)
    wert.adjustsFontForContentSizeCategory = true
    wert.adjustsFontSizeToFitWidth = true
    wert.minimumScaleFactor = 0.5
    wert.textColor = .label
    wert.text = "–"
    let name = UILabel()
    name.text = titel
    name.font = .preferredFont(forTextStyle: .caption1)
    name.adjustsFontForContentSizeCategory = true
    name.textColor = .secondaryLabel
    let stapel = UIStackView(arrangedSubviews: [wert, name])
    stapel.axis = .vertical
    stapel.spacing = 1
    stapel.translatesAutoresizingMaskIntoConstraints = false
    addSubview(stapel)
    NSLayoutConstraint.activate([
      stapel.topAnchor.constraint(equalTo: topAnchor),
      stapel.bottomAnchor.constraint(equalTo: bottomAnchor),
      stapel.leadingAnchor.constraint(equalTo: leadingAnchor),
      stapel.trailingAnchor.constraint(equalTo: trailingAnchor),
    ])
    isAccessibilityElement = true
    accessibilityLabel = titel
    accessibilityValue = "noch kein Wert"
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("ZahlFeld wird nur im Code angelegt")
  }

  var text: String {
    get { wert.text ?? "" }
    set {
      wert.text = newValue
      accessibilityValue = newValue == "–" ? "noch kein Wert" : newValue
    }
  }

  var farbe: UIColor {
    get { wert.textColor }
    set { wert.textColor = newValue }
  }

  /// Runde Systemschrift wie in Fitness und Wetter. Wächst mit der eingestellten Textgröße mit.
  private static func rund(_ groesse: CGFloat) -> UIFont {
    let basis = UIFont.systemFont(ofSize: groesse, weight: .bold)
    let schrift = basis.fontDescriptor.withDesign(.rounded).map { UIFont(descriptor: $0, size: groesse) } ?? basis
    return UIFontMetrics(forTextStyle: .title1).scaledFont(for: schrift, maximumPointSize: groesse * 1.4)
  }
}

/// Live-Scan der Grube: Kamerabild mit dem LiDAR-Netz darüber, gefärbt nach Tiefe. Darunter sofort Folie, Wasser und Tiefe.
final class GrubeScanController: UIViewController {
  /// Genau einmal: (OBJ, nil) nach dem Scan, (nil, Fehlertext) bei einem Fehler, (nil, nil) bei Abbruch.
  var fertig: ((String?, String?) -> Void)?
  var wunsch = ScanWunsch()

  private static let akzent = UIColor { art in
    art.userInterfaceStyle == .dark
      ? UIColor(red: 0.31, green: 0.84, blue: 0.72, alpha: 1)
      : UIColor(red: 0.04, green: 0.43, blue: 0.36, alpha: 1)
  }

  private let ansicht = ARSCNView(frame: .zero)
  private let maler = NetzMaler()
  private let sammler = FarbSammler()
  private let rechnen = DispatchQueue(label: "de.appreich.teichscan.rechnen", qos: .userInitiated)
  private var takt: Timer?
  private var rechnetGerade = false
  private var gestartet = false
  private var grubeGemeldet = false
  private var stand: NetzStand?
  private var wasser: SCNNode?

  private let fertigKnopf = UIButton(configuration: .filled())
  private let abbrechenKnopf = UIButton(configuration: .filled())
  private let wasserKnopf = UIButton(configuration: .tinted())
  private let einstellungenKnopf = UIButton(configuration: .filled())
  private let folieFeld = ZahlFeld(titel: "Folie etwa", groesse: 38)
  private let wasserFeld = ZahlFeld(titel: "Wasser", groesse: 24)
  private let flaecheFeld = ZahlFeld(titel: "Wasserfläche", groesse: 24)
  private let tiefeFeld = ZahlFeld(titel: "Wassertiefe", groesse: 24)
  private let hinweis = UILabel()

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    view.tintColor = Self.akzent

    ansicht.frame = view.bounds
    ansicht.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    ansicht.delegate = maler
    ansicht.automaticallyUpdatesLighting = false
    ansicht.isAccessibilityElement = true
    ansicht.accessibilityLabel = "Kamerabild mit dem gescannten Netz der Grube"
    view.addSubview(ansicht)
    maler.spiegel = wunsch.spiegel

    // Oben: Abbrechen links, Fertig rechts, wie in einem iOS-Blatt.
    abbrechenKnopf.configuration?.title = "Abbrechen"
    abbrechenKnopf.configuration?.cornerStyle = .capsule
    abbrechenKnopf.configuration?.baseBackgroundColor = UIColor.black.withAlphaComponent(0.5)
    abbrechenKnopf.configuration?.baseForegroundColor = .white
    abbrechenKnopf.addAction(UIAction { [weak self] _ in self?.abbrechen() }, for: .touchUpInside)
    fertigKnopf.configuration?.title = "Fertig"
    fertigKnopf.configuration?.cornerStyle = .capsule
    fertigKnopf.configuration?.baseForegroundColor = .white
    fertigKnopf.configuration?.baseBackgroundColor = UIColor(red: 0.04, green: 0.43, blue: 0.36, alpha: 1)
    fertigKnopf.addAction(UIAction { [weak self] _ in self?.beenden() }, for: .touchUpInside)
    let leiste = UIStackView(arrangedSubviews: [abbrechenKnopf, UIView(), fertigKnopf])
    leiste.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(leiste)

    // Unten: große Zahlen, kleine Bezeichnungen, auf einer Glasfläche.
    folieFeld.farbe = Self.akzent
    let zahlen = UIStackView(arrangedSubviews: [wasserFeld, flaecheFeld, tiefeFeld])
    zahlen.distribution = .fillEqually
    zahlen.spacing = 10
    hinweis.font = .preferredFont(forTextStyle: .footnote)
    hinweis.adjustsFontForContentSizeCategory = true
    hinweis.textColor = .secondaryLabel
    hinweis.numberOfLines = 0
    hinweis.text = "Die Kamera startet …"
    wasserKnopf.configuration?.title = "Wasser einfüllen"
    wasserKnopf.configuration?.cornerStyle = .capsule
    wasserKnopf.configuration?.buttonSize = .large
    wasserKnopf.isEnabled = false
    wasserKnopf.addAction(UIAction { [weak self] _ in self?.wasserSchalten() }, for: .touchUpInside)
    einstellungenKnopf.configuration?.title = "Einstellungen öffnen"
    einstellungenKnopf.configuration?.cornerStyle = .capsule
    einstellungenKnopf.configuration?.buttonSize = .large
    einstellungenKnopf.isHidden = true
    einstellungenKnopf.addAction(UIAction { _ in
      if let ziel = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(ziel) }
    }, for: .touchUpInside)
    let unten = UIStackView(arrangedSubviews: [folieFeld, zahlen, hinweis, wasserKnopf, einstellungenKnopf])
    unten.axis = .vertical
    unten.spacing = 10
    unten.setCustomSpacing(12, after: folieFeld)
    let tafel = UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial))
    tafel.layer.cornerRadius = 28
    tafel.layer.cornerCurve = .continuous
    tafel.clipsToBounds = true
    tafel.translatesAutoresizingMaskIntoConstraints = false
    unten.translatesAutoresizingMaskIntoConstraints = false
    tafel.contentView.addSubview(unten)
    view.addSubview(tafel)

    let tafelLinks = tafel.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 10)
    let tafelRechts = tafel.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -10)
    tafelLinks.priority = .defaultHigh
    tafelRechts.priority = .defaultHigh
    NSLayoutConstraint.activate([
      leiste.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8),
      leiste.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
      leiste.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
      abbrechenKnopf.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
      fertigKnopf.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
      // Auf dem iPhone fast randvoll, auf dem iPad höchstens 560 Punkt breit und in der Mitte.
      tafelLinks,
      tafelRechts,
      tafel.widthAnchor.constraint(lessThanOrEqualToConstant: 560),
      tafel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      tafel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -6),
      unten.topAnchor.constraint(equalTo: tafel.contentView.topAnchor, constant: 16),
      unten.bottomAnchor.constraint(equalTo: tafel.contentView.bottomAnchor, constant: -16),
      unten.leadingAnchor.constraint(equalTo: tafel.contentView.leadingAnchor, constant: 18),
      unten.trailingAnchor.constraint(equalTo: tafel.contentView.trailingAnchor, constant: -18),
    ])
    zeigen(nil, lage: nil)
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    guard !gestartet else { return }
    // Die Kamera erst hier anfragen: Der Nutzer hat gerade „Grube jetzt scannen“ getippt und weiß, wofür.
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      starten()
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { [weak self] erlaubt in
        DispatchQueue.main.async {
          MainActor.assumeIsolated {
            if erlaubt { self?.starten() } else { self?.ohneKamera() }
          }
        }
      }
    default:
      ohneKamera()
    }
  }

  private func starten() {
    guard !gestartet, viewIfLoaded?.window != nil else { return }
    gestartet = true
    UIApplication.shared.isIdleTimerDisabled = true
    let einrichtung = ARWorldTrackingConfiguration()
    einrichtung.sceneReconstruction = .mesh
    einrichtung.environmentTexturing = .none
    // Das Tiefenbild zeigt beim Einfärben, welche Punkte gerade wirklich zu sehen sind.
    if wunsch.farbe, ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth) {
      einrichtung.frameSemantics.insert(.sceneDepth)
    }
    ansicht.session.run(einrichtung)
    takt = Timer.scheduledTimer(withTimeInterval: 0.7, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated { self?.messen() }
    }
  }

  private func ohneKamera() {
    hinweis.text = "Ohne Kamera kann die App die Grube nicht scannen. Erlaube den Kamerazugriff für Teich-Scan in den Einstellungen."
    wasserKnopf.isHidden = true
    einstellungenKnopf.isHidden = false
    fertigKnopf.isEnabled = false
  }

  override func viewWillDisappear(_ animated: Bool) {
    super.viewWillDisappear(animated)
    takt?.invalidate()
    takt = nil
    UIApplication.shared.isIdleTimerDisabled = false
    ansicht.session.pause()
  }

  /// Hinweis, wenn die Kamera ihre Lage gerade nicht sicher kennt.
  private static func lageHinweis(_ kamera: ARCamera) -> String? {
    switch kamera.trackingState {
    case .normal:
      return nil
    case .notAvailable:
      return "Die Kamera startet …"
    case .limited(let grund):
      switch grund {
      case .excessiveMotion:
        return "Zu schnell. Bewege das iPhone langsamer."
      case .insufficientFeatures:
        return "Zu wenig zu erkennen. Mehr Licht oder etwas mehr Abstand hilft."
      case .initializing, .relocalizing:
        return "Einen Moment, die Kamera orientiert sich …"
      @unknown default:
        return nil
      }
    }
  }

  /// Regelmäßig im Hintergrund: Farben aus dem Kamerabild holen, dann Oberkante, Tiefe, Flächen und Wasser neu rechnen.
  private func messen() {
    guard !rechnetGerade, let bild = ansicht.session.currentFrame else { return }
    let teile = bild.anchors.compactMap { $0 as? ARMeshAnchor }
    let lage = Self.lageHinweis(bild.camera)
    guard !teile.isEmpty else {
      zeigen(stand, lage: lage)
      return
    }
    rechnetGerade = true
    // Nur das Kamerabild und das Tiefenbild behalten, nicht das ganze ARFrame.
    let foto = wunsch.farbe && lage == nil ? bild.capturedImage : nil
    let tiefenbild = bild.sceneDepth?.depthMap
    let kamera = bild.camera
    let sammler = self.sammler
    let wunsch = self.wunsch
    rechnen.async {
      if let foto { sammler.aufnehmen(bild: foto, tiefenbild: tiefenbild, kamera: kamera, anker: teile) }
      let neu = NetzStand.messen(teile, spiegel: wunsch.spiegel, rand: wunsch.rand)
      DispatchQueue.main.async { [weak self] in
        MainActor.assumeIsolated {
          guard let self else { return }
          self.rechnetGerade = false
          if let neu {
            self.stand = neu
            self.maler.bezug = neu.bezug
          }
          self.zeigen(neu ?? self.stand, lage: lage)
        }
      }
    }
  }

  private func zeigen(_ s: NetzStand?, lage: String?) {
    let zahl = NumberFormatter()
    zahl.locale = Locale(identifier: "de_DE")
    func text(_ x: Float, _ einheit: String, stellen: Int) -> String {
      zahl.minimumFractionDigits = stellen
      zahl.maximumFractionDigits = stellen
      return "\(zahl.string(from: NSNumber(value: x)) ?? "–") \(einheit)"
    }
    guard let s, s.grube >= 1 else {
      folieFeld.text = "–"
      wasserFeld.text = "–"
      flaecheFeld.text = "–"
      tiefeFeld.text = "–"
      wasserKnopf.isEnabled = false
      if gestartet {
        hinweis.text = lage ?? "Die Grube ins Bild nehmen. Etwa 1 m Gelände rundherum mitscannen, daraus wird die Oberkante."
      }
      return
    }
    if s.folie.x > 0 {
      zahl.minimumFractionDigits = 1
      zahl.maximumFractionDigits = 1
      let l = zahl.string(from: NSNumber(value: s.folie.x)) ?? "–", b = zahl.string(from: NSNumber(value: s.folie.y)) ?? "–"
      folieFeld.text = "\(l) × \(b) m"
    } else {
      folieFeld.text = "–"
    }
    wasserFeld.text = text(s.volumen, "m³", stellen: 1)
    flaecheFeld.text = text(s.wasserflaeche, "m²", stellen: 1)
    tiefeFeld.text = text(Swift.max(0, s.tiefe - wunsch.spiegel), "m", stellen: 2)
    wasserKnopf.isEnabled = s.tiefe > 0.2 && fertigKnopf.isEnabled
    hinweis.text = lage ?? "Weiter rundherum gehen, bis die ganze Grube farbig ist. Steile Stufen auch von der anderen Seite. Dann „Fertig“: danach kommt die genaue Rechnung."
    if !grubeGemeldet {
      grubeGemeldet = true
      UIImpactFeedbackGenerator(style: .medium).impactOccurred()
      UIAccessibility.post(notification: .announcement, argument: "Grube erkannt")
    }
  }

  /// Wasserfläche über der Grube, die vom Boden bis zum Wasserspiegel steigt. Das Netz verdeckt sie außerhalb der Grube.
  private func wasserSchalten() {
    if let alt = wasser {
      alt.removeFromParentNode()
      wasser = nil
      wasserKnopf.configuration?.title = "Wasser einfüllen"
      return
    }
    guard let s = stand else { return }
    let groesse = s.bis - s.von + SIMD2<Float>(0.4, 0.4)
    let mitte = (s.von + s.bis) / 2
    let ebene = SCNPlane(width: CGFloat(groesse.x), height: CGFloat(groesse.y))
    let stoff = SCNMaterial()
    stoff.lightingModel = .constant
    stoff.diffuse.contents = UIColor(red: 0.23, green: 0.51, blue: 0.77, alpha: 1)
    stoff.transparency = 0.55
    stoff.isDoubleSided = true
    stoff.writesToDepthBuffer = false
    ebene.firstMaterial = stoff
    let knoten = SCNNode(geometry: ebene)
    knoten.eulerAngles.x = -.pi / 2
    knoten.renderingOrder = 10
    knoten.position = SCNVector3(mitte.x, s.bezug - s.tiefe, mitte.y)
    ansicht.scene.rootNode.addChildNode(knoten)
    let ziel = SCNVector3(mitte.x, s.bezug - Swift.max(0.02, wunsch.spiegel), mitte.y)
    let steigen = SCNAction.move(to: ziel, duration: UIAccessibility.isReduceMotionEnabled ? 0 : 5)
    steigen.timingMode = .easeOut
    knoten.runAction(steigen)
    wasser = knoten
    wasserKnopf.configuration?.title = "Wasser ablassen"
  }

  private func beenden() {
    guard let bild = ansicht.session.currentFrame else {
      hinweis.text = "Es wurde noch nichts gescannt."
      return
    }
    let teile = bild.anchors.compactMap { $0 as? ARMeshAnchor }
    guard !teile.isEmpty else {
      hinweis.text = "Es wurde noch nichts gescannt."
      return
    }
    fertigKnopf.isEnabled = false
    abbrechenKnopf.isEnabled = false
    wasserKnopf.isEnabled = false
    fertigKnopf.configuration?.title = "Wird gespeichert …"
    hinweis.text = "Der Scan wird gespeichert und gleich genau ausgewertet."
    UINotificationFeedbackGenerator().notificationOccurred(.success)
    takt?.invalidate()
    takt = nil
    // Ein letztes Mal Farben holen, damit auch die zuletzt gescannten Stellen eine haben.
    let foto = wunsch.farbe ? bild.capturedImage : nil
    let tiefenbild = bild.sceneDepth?.depthMap
    let kamera = bild.camera
    let sammler = self.sammler
    ansicht.session.pause()
    rechnen.async {
      if let foto { sammler.aufnehmen(bild: foto, tiefenbild: tiefenbild, kamera: kamera, anker: teile) }
      let obj = ObjExport.text(teile, farben: foto == nil ? nil : sammler)
      ObjExport.sichern(obj)
      DispatchQueue.main.async { [weak self] in
        MainActor.assumeIsolated { self?.melden(obj, nil) }
      }
    }
  }

  private func abbrechen() {
    takt?.invalidate()
    takt = nil
    ansicht.session.pause()
    melden(nil, nil)
  }

  private func melden(_ obj: String?, _ fehler: String?) {
    let rueckruf = fertig
    fertig = nil
    rueckruf?(obj, fehler)
  }
}
