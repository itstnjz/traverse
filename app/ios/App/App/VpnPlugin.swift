import Capacitor
import NetworkExtension
import UIKit
import WebKit

/// Registers the VPN bridge with the web interface.
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(VpnPlugin())
        #if FREE
        webView?.configuration.userContentController.addUserScript(WKUserScript(source: "window.traverseFree=1", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif
    }

    #if FREE && DEBUG
    // Lets test/browser/run.sh open the browser with a configuration of its own. Not part of the app people install.
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        let e = ProcessInfo.processInfo.environment
        guard #available(iOS 17.0, *), presentedViewController == nil, let c = e["TRAVERSE_CONFIG"], let u = URL(string: e["TRAVERSE_URL"] ?? "") else { return }
        LocalXray.shared.start(c.replacingOccurrences(of: "LOCALPORT", with: String(LocalXray.shared.port))) { error in
            print("Xray:", error ?? "started")
            let b = BrowserViewController.shared()
            b.modalPresentationStyle = .fullScreen
            self.present(b, animated: false) { b.open(u) }
        }
    }
    #endif
}

/// What the interface can ask of the iPhone. The VPN runs in the Tunnel extension; this only starts it and talks to it.
@objc(VpnPlugin)
class VpnPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "VpnPlugin", jsName = "Vpn"
    let pluginMethods: [CAPPluginMethod] = ["fetchText", "ping", "ports", "start", "stop", "status", "metrics", "clipboard", "openUrl", "openProfile", "browse"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }
    #if !FREE
    private var manager: NETunnelProviderManager?, watching: NSObjectProtocol?, port = 0

    override func load() {
        watching = NotificationCenter.default.addObserver(forName: .NEVPNStatusDidChange, object: nil, queue: .main) { [weak self] n in
            guard let self = self, let c = n.object as? NEVPNConnection, c === self.manager?.connection else { return }
            if c.status == .disconnected || c.status == .invalid { self.notifyListeners("state", data: ["running": false]) }
            if c.status == .connected { self.notifyListeners("state", data: ["running": true]) }
        }
    }

    private func find(_ done: @escaping (NETunnelProviderManager?) -> Void) {
        if let m = manager { return done(m) }
        NETunnelProviderManager.loadAllFromPreferences { l, _ in
            DispatchQueue.main.async { self.manager = l?.first; done(l?.first) }
        }
    }

    private func send(_ m: [String: Any], _ done: @escaping ([String: Any]?) -> Void) {
        guard let s = manager?.connection as? NETunnelProviderSession, s.status == .connected, let d = try? JSONSerialization.data(withJSONObject: m) else { return done(nil) }
        do {
            try s.sendProviderMessage(d) { r in done(r.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }) }
        } catch { done(nil) }
    }

    @objc func start(_ call: CAPPluginCall) {
        guard let config = call.getString("config") else { return call.reject("No configuration") }
        find { found in
            // While the VPN is up, a new configuration goes straight to it. The iPhone stays covered in between.
            if found?.connection.status == .connected {
                return self.send(["do": "config", "config": config]) { r in
                    r?["ok"] as? Bool == true ? call.resolve() : call.reject(r?["error"] as? String ?? "The VPN did not answer")
                }
            }
            let m = found ?? NETunnelProviderManager(), p = NETunnelProviderProtocol()
            p.providerBundleIdentifier = (Bundle.main.bundleIdentifier ?? "") + ".tunnel"
            p.serverAddress = "Traverse"
            m.protocolConfiguration = p
            m.localizedDescription = "Traverse"
            m.isEnabled = true
            // The first save makes iOS ask whether Traverse may add a VPN.
            m.saveToPreferences { e in
                if e != nil { return call.reject("Allow the VPN request to connect", "DENIED") }
                m.loadFromPreferences { e in
                    DispatchQueue.main.async {
                        if let e = e { return call.reject(e.localizedDescription) }
                        self.manager = m
                        do { try m.connection.startVPNTunnel(options: ["config": config as NSString]) } catch { return call.reject(error.localizedDescription) }
                        self.wait(m.connection, 60, false, call)
                    }
                }
            }
        }
    }

    private func wait(_ c: NEVPNConnection, _ left: Int, _ begun: Bool, _ call: CAPPluginCall) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
            if c.status == .connected { return call.resolve() }
            let ended = c.status == .disconnected || c.status == .invalid
            if left > 0, !(ended && (begun || left < 48)) { return self.wait(c, left - 1, begun || !ended, call) }
            if #available(iOS 16.0, *) {
                c.fetchLastDisconnectError { e in call.reject(e?.localizedDescription ?? "The VPN did not start") }
            } else { call.reject("The VPN did not start") }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        find { m in
            guard let c = m?.connection, c.status != .disconnected, c.status != .invalid else { return call.resolve() }
            c.stopVPNTunnel()
            self.gone(c, 24, call)
        }
    }

    private func gone(_ c: NEVPNConnection, _ left: Int, _ call: CAPPluginCall) {
        if c.status == .disconnected || left == 0 { return call.resolve() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.gone(c, left - 1, call) }
    }

    @objc func status(_ call: CAPPluginCall) {
        find { m in
            let on = m?.connection.status == .connected
            call.resolve(["running": on, "since": on ? (m?.connection.connectedDate ?? Date()).timeIntervalSince1970 * 1000 : 0])
        }
    }

    @objc func metrics(_ call: CAPPluginCall) {
        let port = call.getInt("port") ?? 0
        find { _ in self.send(["do": "metrics", "port": port]) { call.resolve(["result": $0 ?? [:]]) } }
    }

    @objc func ping(_ call: CAPPluginCall) {
        let list = (call.getArray("list") ?? []).compactMap { $0 as? [String: Any] }
        find { m in
            if m?.connection.status == .connected { return self.send(["do": "ping", "list": list]) { call.resolve(["result": $0?["result"] ?? list.map { _ in -1 }]) } }
            DispatchQueue.global().async { call.resolve(["result": Probe.run(list)]) }
        }
    }

    @objc func ports(_ call: CAPPluginCall) { call.resolve(["ports": [0, Int.random(in: 20000...59000)]]) }
    @objc func browse(_ call: CAPPluginCall) { call.reject("Not in this version") }
    #else
    // The free version: Xray runs inside the app and carries only the app's own browser.
    @objc func start(_ call: CAPPluginCall) {
        guard #available(iOS 17.0, *) else { return call.reject("This version of Traverse needs iOS 17 or newer", "OLD") }
        guard let config = call.getString("config") else { return call.reject("No configuration") }
        LocalXray.shared.start(config) { e in e.map { call.reject($0) } ?? call.resolve() }
    }

    @objc func stop(_ call: CAPPluginCall) { LocalXray.shared.stop { call.resolve() } }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["running": LocalXray.shared.running, "since": (LocalXray.shared.since?.timeIntervalSince1970 ?? 0) * 1000]) }
    }

    @objc func metrics(_ call: CAPPluginCall) {
        guard let port = call.getInt("port"), let u = URL(string: "http://127.0.0.1:\(port)/debug/vars") else { return call.resolve(["result": [String: Any]()]) }
        URLSession.shared.dataTask(with: u) { d, _, _ in call.resolve(["result": d.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] } ?? [:]]) }.resume()
    }

    @objc func ping(_ call: CAPPluginCall) {
        let list = (call.getArray("list") ?? []).compactMap { $0 as? [String: Any] }
        DispatchQueue.global().async { call.resolve(["result": Probe.run(list)]) }
    }

    @objc func ports(_ call: CAPPluginCall) {
        var m = LocalXray.shared.port
        while m == LocalXray.shared.port { m = Int.random(in: 20000...59000) }
        call.resolve(["ports": [LocalXray.shared.port, m]])
    }

    @objc func browse(_ call: CAPPluginCall) {
        guard #available(iOS 17.0, *) else { return call.reject("This version of Traverse needs iOS 17 or newer", "OLD") }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController, host.presentedViewController == nil else { return call.resolve() }
            let b = BrowserViewController.shared()
            b.modalPresentationStyle = .fullScreen
            host.present(b, animated: true) { call.resolve() }
        }
    }
    #endif

    @objc func fetchText(_ call: CAPPluginCall) {
        guard let u = URL(string: call.getString("url") ?? ""), ["http", "https"].contains(u.scheme?.lowercased()) else { return call.reject("address") }
        var r = URLRequest(url: u, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        r.setValue("Traverse/2.0 v2ray", forHTTPHeaderField: "User-Agent")
        URLSession.shared.dataTask(with: r) { d, a, e in
            guard let a = a as? HTTPURLResponse, let d = d, d.count < 8 << 20 else { return call.reject(e?.localizedDescription ?? "No answer") }
            var h = [String: String]()
            for (k, v) in a.allHeaderFields { h[String(describing: k).lowercased()] = String(describing: v) }
            call.resolve(["status": a.statusCode, "body": String(decoding: d, as: UTF8.self), "headers": h])
        }.resume()
    }

    @objc func clipboard(_ call: CAPPluginCall) { DispatchQueue.main.async { call.resolve(["text": UIPasteboard.general.string ?? ""]) } }

    @objc func openUrl(_ call: CAPPluginCall) {
        guard let u = URL(string: call.getString("url") ?? ""), ["http", "https"].contains(u.scheme?.lowercased()) else { return call.reject("address") }
        DispatchQueue.main.async { UIApplication.shared.open(u) { ok in ok ? call.resolve() : call.reject("Could not open the page") } }
    }

    /// Hands an OpenVPN profile to another app through the share sheet.
    @objc func openProfile(_ call: CAPPluginCall) {
        let name = (call.getString("name") ?? "traverse.ovpn").replacingOccurrences(of: "/", with: "_"), f = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do { try Data((call.getString("text") ?? "").utf8).write(to: f, options: [.atomic, .completeFileProtection]) } catch { return call.reject(error.localizedDescription) }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController else { return call.reject("No window") }
            let s = UIActivityViewController(activityItems: [f], applicationActivities: nil)
            s.popoverPresentationController?.sourceView = host.view
            s.popoverPresentationController?.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.maxY - 80, width: 1, height: 1)
            s.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: f) }
            host.present(s, animated: true) { call.resolve() }
        }
    }
}
