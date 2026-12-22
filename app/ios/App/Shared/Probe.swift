import Foundation

/// Measures how quickly TCP ports open. Used by the app, and by the tunnel while the VPN is on: the app's own
/// connections go through the VPN then, so only the tunnel can see the real network.
enum Probe {
    static func run(_ list: [[String: Any]]) -> [Int] {
        var out = [Int](repeating: -1, count: list.count)
        let lock = NSLock()
        for start in stride(from: 0, to: list.count, by: 48) {
            let n = min(48, list.count - start)
            DispatchQueue.concurrentPerform(iterations: n) { k in
                let x = list[start + k]
                var ms = 0
                if x["udp"] as? Bool != true, let host = x["host"] as? String, let port = x["port"] as? Int {
                    ms = open(host, port, x["quick"] as? Bool == true ? 1400 : 2500)
                }
                lock.lock(); out[start + k] = ms; lock.unlock()
            }
        }
        return out
    }

    private static func open(_ host: String, _ port: Int, _ limit: Int32) -> Int {
        var hints = addrinfo(), res: UnsafeMutablePointer<addrinfo>?
        hints.ai_socktype = SOCK_STREAM
        guard getaddrinfo(host, String(port), &hints, &res) == 0, let a = res else { return -1 }
        defer { freeaddrinfo(res) }
        let s = socket(a.pointee.ai_family, SOCK_STREAM, 0)
        guard s >= 0 else { return -1 }
        defer { close(s) }
        _ = fcntl(s, F_SETFL, fcntl(s, F_GETFL, 0) | O_NONBLOCK)
        let t = DispatchTime.now().uptimeNanoseconds
        if connect(s, a.pointee.ai_addr, a.pointee.ai_addrlen) != 0 {
            guard errno == EINPROGRESS else { return -1 }
            var p = pollfd(fd: s, events: Int16(POLLOUT), revents: 0)
            guard poll(&p, 1, limit) == 1 else { return -1 }
            var e: Int32 = 0, l = socklen_t(MemoryLayout<Int32>.size)
            guard getsockopt(s, SOL_SOCKET, SO_ERROR, &e, &l) == 0, e == 0 else { return -1 }
        }
        return max(1, Int((DispatchTime.now().uptimeNanoseconds - t) / 1_000_000))
    }
}
