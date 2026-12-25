import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Share, StyleSheet, useColorScheme, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import GrubeScan from "./modules/grube-scan";
import { WERKZEUG_HTML } from "./werkzeug";

/** Teile, in denen der OBJ-Text an die Webseite geht. Ein Scan hat schnell 10 bis 20 MB. */
const TEIL = 512 * 1024;
/** Eigene Herkunft der eingebauten Seite, damit localStorage und der Scan-Verlauf funktionieren. Die Endung .invalid ist reserviert: Diese Adresse kann es im Netz nie geben. */
const HERKUNFT = "https://teich-scan.invalid/";

/** Zahl aus der Webseite nur annehmen, wenn sie eine ist, und begrenzen. */
const zahl = (v: unknown, min: number, max: number, sonst: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : sonst;

export default function App() {
  // <object> umgeht einen Typfehler im Paket (Props würden sonst zu `never`), zur Laufzeit egal.
  const web = useRef<WebView<object>>(null);
  const [lidar, setLidar] = useState<boolean | null>(null);
  const laeuft = useRef(false);
  const dunkel = useColorScheme() === "dark";
  const grund = dunkel ? "#000000" : "#f2f2f7";

  useEffect(() => {
    GrubeScan.istVerfuegbar().then(setLidar, () => setLidar(false));
  }, []);

  const js = (code: string) => web.current?.injectJavaScript(`${code};true;`);

  async function scannen(farbe: boolean, rand: number, spiegel: number) {
    if (laeuft.current) return;
    laeuft.current = true;
    try {
      const obj = await GrubeScan.scannen(farbe, rand, spiegel);
      if (!obj) return js("window.teichScanAbbruch && window.teichScanAbbruch()");
      js("window.teichScanStart && window.teichScanStart()");
      // JSON.stringify macht aus dem Text ein sicheres JavaScript-Literal: Der Scan kann keinen Code einschleusen.
      for (let i = 0; i < obj.length; i += TEIL) js(`window.teichScanTeil(${JSON.stringify(obj.slice(i, i + TEIL))})`);
      const name = `Scan ${new Date().toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}`;
      js(`window.teichScanFertig(${JSON.stringify(name)})`);
    } catch (e) {
      js(`window.teichScanFehler(${JSON.stringify(e instanceof Error ? e.message : "Der Scan ist fehlgeschlagen.")})`);
    } finally {
      laeuft.current = false;
    }
  }

  /** Nachrichten der Webseite: nur die zwei bekannten Arten, jeder Wert wird geprüft. */
  function nachricht(e: WebViewMessageEvent) {
    try {
      const n = JSON.parse(e.nativeEvent.data) as Record<string, unknown>;
      if (n.typ === "scannen") {
        void scannen(n.farbe !== false, zahl(n.rand, 0, 2, 0.5), zahl(n.spiegel, 0, 0.5, 0.1));
      } else if (n.typ === "teilen" && typeof n.text === "string" && n.text.length > 0) {
        void Share.share({ message: n.text.slice(0, 20000) }).catch(() => {});
      }
    } catch {
      // Keine gültige Nachricht.
    }
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <SafeAreaView style={[stil.seite, { backgroundColor: grund }]} edges={["top"]}>
        {lidar === null ? (
          <View style={stil.warten}>
            <ActivityIndicator />
          </View>
        ) : (
          <WebView<object>
            ref={web}
            source={{ html: WERKZEUG_HTML, baseUrl: HERKUNFT }}
            // Die Seite ist fest eingebaut. Sie darf nirgendwohin wechseln und nichts außerhalb öffnen.
            originWhitelist={["*"]}
            onShouldStartLoadWithRequest={(anfrage) => anfrage.url === HERKUNFT || anfrage.url.startsWith(`${HERKUNFT}#`) || anfrage.url === "about:blank"}
            injectedJavaScriptBeforeContentLoaded={`window.teichApp=${JSON.stringify({ lidar })};true;`}
            onMessage={nachricht}
            allowsBackForwardNavigationGestures={false}
            allowsLinkPreview={false}
            javaScriptCanOpenWindowsAutomatically={false}
            // Sonst macht iOS aus Zahlen wie „12.100“ Telefon-Links.
            dataDetectorTypes="none"
            // Die Seite reicht bis unter den Home-Balken und hält selbst Abstand (safe-area-inset-bottom).
            contentInsetAdjustmentBehavior="never"
            automaticallyAdjustContentInsets={false}
            bounces={false}
            style={[stil.web, { backgroundColor: grund }]}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const stil = StyleSheet.create({
  seite: { flex: 1 },
  web: { flex: 1 },
  warten: { flex: 1, alignItems: "center", justifyContent: "center" },
});
