import Foundation
import LibXray
import Network
import NetworkExtension

/// The VPN itself. iOS runs it in its own process and hands it all of the phone's traffic, which goes to Xray.
/// iOS ends this process if it uses much more than 50 MB, so it holds nothing it does not need.
class PacketTunnelProvider: NEPacketTunnelProvider {
    private let work = DispatchQueue(label: "ac.accountor.traverse.tunnel")
    private var config = "", running = false, route = "", monitor: NWPathMonitor?

    // Kept so the VPN can also be switched on from the iPhone's own Settings.
    private var file: URL { FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("tunnel.json") }

    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        let given = options?["config"] as? String ?? (try? String(contentsOf: file, encoding: .utf8)) ?? ""
        guard !given.isEmpty else { return completionHandler(fail("Open Traverse and connect there first")) }
        let s = NEPacketTunnelNetworkSettings(tunnelRemoteAddress: "127.0.0.1")
        s.mtu = 1500
        let v4 = NEIPv4Settings(addresses: ["172.19.0.1"], subnetMasks: ["255.255.255.252"])
        v4.includedRoutes = [.default()]
        s.ipv4Settings = v4
        // IPv6 always enters the tunnel, so nothing leaks around it. The configuration refuses it unless it is turned on.
        let v6 = NEIPv6Settings(addresses: ["fdfe:dcba:9876::1"], networkPrefixLengths: [126])
        v6.includedRoutes = [.default()]
        s.ipv6Settings = v6
        let dns = NEDNSSettings(servers: ["1.1.1.1", "8.8.8.8"])
        dns.matchDomains = [""]
        s.dnsSettings = dns
        setTunnelNetworkSettings(s) { error in
            if let error = error { return completionHandler(error) }
            self.work.async {
                do {
                    try self.launch(given)
                    self.follow()
                    completionHandler(nil)
                } catch { completionHandler(error) }
            }
        }
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        work.async {
            self.monitor?.cancel()
            self.monitor = nil
            self.halt()
            completionHandler()
        }
    }

    /// Messages from the app: a new configuration, live numbers, or a search for open ports.
    override func handleAppMessage(_ data: Data, completionHandler: ((Data?) -> Void)?) {
        let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        let reply = { (o: [String: Any]) in completionHandler?(try? JSONSerialization.data(withJSONObject: o)); return }
        switch m["do"] as? String {
        case "config":
            work.async {
                do { try self.launch(m["config"] as? String ?? ""); reply(["ok": true]) } catch { reply(["error": error.localizedDescription]) }
            }
        case "metrics":
            guard let port = m["port"] as? Int, let url = URL(string: "http://127.0.0.1:\(port)/debug/vars") else { return reply([:]) }
            URLSession.shared.dataTask(with: url) { d, _, _ in completionHandler?(d ?? Data("{}".utf8)) }.resume()
        case "ping":
            DispatchQueue.global().async { reply(["result": Probe.run(m["list"] as? [[String: Any]] ?? [])]) }
        default: reply([:])
        }
    }

    private func launch(_ text: String) throws {
        guard var c = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] else { throw fail("The configuration could not be read") }
        guard let fd = tunnelDescriptor() else { throw fail("iOS did not open the tunnel") }
        halt()
        c["env"] = ["xray.tun.fd": String(fd)]
        let full = String(decoding: try JSONSerialization.data(withJSONObject: c), as: UTF8.self)
        try call("runXray", ["xrayJson": full])
        running = true
        config = text
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? Data(text.utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private func halt() {
        if running { try? call("stopXray", [:]) }
        running = false
    }

    /// Moving between Wi-Fi and mobile data leaves every connection dead, so Xray starts afresh on the new network.
    private func follow() {
        let m = NWPathMonitor()
        m.pathUpdateHandler = { [weak self] p in
            guard let self = self, p.status == .satisfied, let i = p.availableInterfaces.first(where: { !$0.name.hasPrefix("utun") }) else { return }
            let now = i.name
            defer { self.route = now }
            if !self.route.isEmpty, self.route != now, self.running { try? self.launch(self.config) }
        }
        m.start(queue: work)
        monitor = m
    }

    private func call(_ method: String, _ payload: [String: Any]) throws {
        let q = try JSONSerialization.data(withJSONObject: ["apiVersion": 3, "method": method, "payload": payload])
        let answer: UnsafeMutablePointer<CChar>? = String(decoding: q, as: UTF8.self).withCString { CGoInvoke(UnsafeMutablePointer(mutating: $0)) }
        guard let a = answer else { throw fail("Xray did not answer") }
        defer { CGoFree(a) }
        let r = (try? JSONSerialization.jsonObject(with: Data(String(cString: a).utf8))) as? [String: Any]
        if r?["success"] as? Bool != true { throw fail(r?["error"] as? String ?? "Xray did not start") }
    }

    /// iOS does not hand out the tunnel's descriptor, so look for the one socket that is a utun interface.
    private func tunnelDescriptor() -> Int32? {
        var name = [CChar](repeating: 0, count: 64)
        for fd: Int32 in 0...1024 {
            var len = socklen_t(name.count)
            if getsockopt(fd, 2, 2, &name, &len) == 0, String(cString: name).hasPrefix("utun") { return fd } // SYSPROTO_CONTROL, UTUN_OPT_IFNAME
        }
        return nil
    }

    private func fail(_ s: String) -> NSError { NSError(domain: "Traverse", code: 1, userInfo: [NSLocalizedDescriptionKey: s]) }
}
