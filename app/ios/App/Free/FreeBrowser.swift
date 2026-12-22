import LibXray
import Network
import UIKit
import WebKit

/// The free version cannot use the iPhone's VPN permission, because Apple gives that only to paid accounts.
/// So Xray runs inside the app, and a browser inside the app sends everything through it.
final class LocalXray {
    static let shared = LocalXray()
    private let work = DispatchQueue(label: "ac.accountor.traverse.xray")
    private var config = "", slept = false
    private(set) var since: Date?
    var running: Bool { since != nil }

    /// Always the same port, so the browser's proxy setting never has to change while pages are open.
    let port: Int = {
        let d = UserDefaults.standard, saved = d.integer(forKey: "localPort")
        if saved > 0 { return saved }
        let p = Int.random(in: 20000...59000)
        d.set(p, forKey: "localPort")
        return p
    }()

    private init() {
        let c = NotificationCenter.default
        c.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in self.slept = true }
        // iOS closes a sleeping app's connections, so Xray starts afresh when the app is opened again.
        c.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { _ in
            guard self.slept, self.running else { return }
            self.slept = false
            self.start(self.config) { _ in }
        }
    }

    func start(_ text: String, _ done: @escaping (String?) -> Void) {
        work.async {
            if self.running { _ = self.call("stopXray", [:]) }
            let e = self.call("runXray", ["xrayJson": text])
            DispatchQueue.main.async {
                self.config = text
                self.since = e == nil ? (self.since ?? Date()) : nil
                done(e)
            }
        }
    }

    func stop(_ done: @escaping () -> Void) {
        work.async {
            if self.running { _ = self.call("stopXray", [:]) }
            DispatchQueue.main.async { self.since = nil; done() }
        }
    }

    private func call(_ method: String, _ payload: [String: Any]) -> String? {
        guard let q = try? JSONSerialization.data(withJSONObject: ["apiVersion": 3, "method": method, "payload": payload]),
              let a = String(decoding: q, as: UTF8.self).withCString({ CGoInvoke(UnsafeMutablePointer(mutating: $0)) }) else { return "Xray did not answer" }
        defer { CGoFree(a) }
        let r = (try? JSONSerialization.jsonObject(with: Data(String(cString: a).utf8))) as? [String: Any]
        return r?["success"] as? Bool == true ? nil : r?["error"] as? String ?? "Xray did not start"
    }
}

@available(iOS 17.0, *)
final class BrowserViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, UITextFieldDelegate {
    private static var kept: BrowserViewController?
    /// One browser for as long as the app is open, so pages are still there after closing it.
    static func shared() -> BrowserViewController { if kept == nil { kept = BrowserViewController() }; return kept! }

    private var web: WKWebView!, watch = [NSKeyValueObservation]()
    private let field = UITextField(), line = UIProgressView(progressViewStyle: .bar)
    private var back: UIBarButtonItem!, forward: UIBarButtonItem!, reload: UIBarButtonItem!
    private let fa = Locale.preferredLanguages.first?.hasPrefix("fa") == true
    private func say(_ en: String, _ f: String) -> String { fa ? f : en }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        // The browser has its own storage with the proxy set before its first connection. If Xray is off, pages fail; they never go around it.
        let store = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "6B1F2B0E-6D0C-4C43-9C53-7A2D3E1F0A11")!)
        var proxy = ProxyConfiguration(socksv5Proxy: .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: UInt16(LocalXray.shared.port))!))
        proxy.allowFailover = false
        store.proxyConfigurations = [proxy]
        let c = WKWebViewConfiguration()
        c.websiteDataStore = store
        c.allowsInlineMediaPlayback = true
        // Voice and video calls in pages would connect directly and show the real address.
        c.userContentController.addUserScript(WKUserScript(source: "for(const k of ['RTCPeerConnection','webkitRTCPeerConnection'])try{Object.defineProperty(window,k,{value:undefined})}catch(e){}", injectionTime: .atDocumentStart, forMainFrameOnly: false))
        web = WKWebView(frame: .zero, configuration: c)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true

        field.placeholder = say("Search or enter an address", "جست‌وجو یا نشانی سایت")
        field.accessibilityLabel = field.placeholder
        field.backgroundColor = .secondarySystemBackground
        field.layer.cornerRadius = 20
        field.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 16, height: 1)); field.leftViewMode = .always
        field.clearButtonMode = .whileEditing
        field.keyboardType = .webSearch
        field.returnKeyType = .go
        field.autocapitalizationType = .none
        field.autocorrectionType = .no
        field.delegate = self
        let close = UIButton(type: .system, primaryAction: UIAction(title: say("Done", "بستن")) { [weak self] _ in self?.dismiss(animated: true) })
        close.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        close.setContentHuggingPriority(.required, for: .horizontal)
        close.setContentCompressionResistancePriority(.required, for: .horizontal)
        let top = UIStackView(arrangedSubviews: [field, close]); top.spacing = 12

        func item(_ icon: String, _ name: String, _ f: @escaping () -> Void) -> UIBarButtonItem {
            let b = UIBarButtonItem(image: UIImage(systemName: icon), primaryAction: UIAction { _ in f() })
            b.accessibilityLabel = name
            return b
        }
        back = item("chevron.backward", say("Back", "قبلی")) { [weak self] in _ = self?.web.goBack() }
        forward = item("chevron.forward", say("Forward", "بعدی")) { [weak self] in _ = self?.web.goForward() }
        reload = item("arrow.clockwise", say("Reload", "بارگذاری دوباره")) { [weak self] in _ = self?.web.reload() }
        let first = item("square.grid.2x2", say("Start page", "صفحهٔ شروع")) { [weak self] in self?.showStart() }
        let bar = UIToolbar(frame: CGRect(x: 0, y: 0, width: 400, height: 44))
        bar.items = [back, .flexibleSpace(), forward, .flexibleSpace(), first, .flexibleSpace(), reload]
        for v in [top, line, web!, bar] { v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v) }
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            top.topAnchor.constraint(equalTo: g.topAnchor, constant: 8), top.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 14), top.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -14), field.heightAnchor.constraint(equalToConstant: 42),
            line.topAnchor.constraint(equalTo: top.bottomAnchor, constant: 8), line.leadingAnchor.constraint(equalTo: view.leadingAnchor), line.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.topAnchor.constraint(equalTo: line.bottomAnchor), web.leadingAnchor.constraint(equalTo: view.leadingAnchor), web.trailingAnchor.constraint(equalTo: view.trailingAnchor), web.bottomAnchor.constraint(equalTo: bar.topAnchor),
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor), bar.trailingAnchor.constraint(equalTo: view.trailingAnchor), bar.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
        ])
        watch = [
            web.observe(\.estimatedProgress) { [weak self] w, _ in self?.line.progress = Float(w.estimatedProgress); self?.line.alpha = w.estimatedProgress < 1 ? 1 : 0 },
            web.observe(\.canGoBack, options: .initial) { [weak self] w, _ in self?.back.isEnabled = w.canGoBack },
            web.observe(\.canGoForward, options: .initial) { [weak self] w, _ in self?.forward.isEnabled = w.canGoForward },
            web.observe(\.url) { [weak self] w, _ in if let s = self, !s.field.isEditing { s.field.text = w.url?.scheme?.hasPrefix("http") == true ? w.url?.host : "" } },
        ]
        showStart()
    }

    func open(_ u: URL) { loadViewIfNeeded(); web.load(URLRequest(url: u)) }

    private func showStart() {
        let tiles = [("Google", "https://www.google.com"), ("YouTube", "https://m.youtube.com"), ("Instagram", "https://www.instagram.com"), ("Telegram", "https://web.telegram.org"), ("WhatsApp", "https://web.whatsapp.com"), ("X", "https://x.com")]
            .map { "<a href=\"\($0.1)\">\($0.0)</a>" }.joined()
        web.loadHTMLString("""
        <!doctype html><html lang="\(fa ? "fa" : "en")" dir="\(fa ? "rtl" : "ltr")"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
        :root{color-scheme:light dark;--p:#f7fafd;--c:#fff;--i:#0b1424;--m:#566378}@media(prefers-color-scheme:dark){:root{--p:#090e16;--c:#131b28;--i:#eaf0f8;--m:#98a6ba}}
        body{margin:0;padding:28px 18px;background:var(--p);color:var(--i);font:17px/1.5 -apple-system}h1{font-size:28px;line-height:1.25;margin:0 0 6px}p{color:var(--m);margin:0 0 24px;font-size:15px}
        div{display:grid;grid-template-columns:1fr 1fr;gap:12px}a{background:var(--c);color:inherit;text-decoration:none;font-weight:600;border-radius:22px;padding:22px 18px;direction:ltr;text-align:start}</style>
        <h1>\(say("Open internet", "اینترنت آزاد"))</h1><p>\(say("Pages in this browser go through Traverse. Other apps do not.", "صفحه‌های این مرورگر از Traverse می‌گذرند. برنامه‌های دیگر نه."))</p><div>\(tiles)</div></html>
        """, baseURL: nil)
    }

    func textFieldDidBeginEditing(_ f: UITextField) {
        if web.url?.scheme?.hasPrefix("http") == true { f.text = web.url?.absoluteString }
        DispatchQueue.main.async { f.selectAll(nil) }
    }

    func textFieldShouldReturn(_ f: UITextField) -> Bool {
        let s = (f.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        f.resignFirstResponder()
        guard !s.isEmpty else { return true }
        if s.lowercased().hasPrefix("http://") || s.lowercased().hasPrefix("https://"), let u = URL(string: s) { open(u); return true }
        if !s.contains(" "), s.contains("."), let u = URL(string: "https://" + s) { open(u); return true }
        var q = URLComponents(string: "https://www.google.com/search")!
        q.queryItems = [URLQueryItem(name: "q", value: s)]
        open(q.url!)
        return true
    }

    // Links to other apps would leave the browser, and with it the connection.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(["http", "https", "about", "blob", "data"].contains(a.request.url?.scheme?.lowercased() ?? "") ? .allow : .cancel)
    }

    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if a.targetFrame == nil { w.load(a.request) }
        return nil
    }

    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        let c = (e as NSError).code
        if c == NSURLErrorCancelled || c == 102 { return }
        let a = UIAlertController(title: say("The page did not open", "صفحه باز نشد"), message: LocalXray.shared.running ? say("Check the address, or try again.", "نشانی را بررسی یا دوباره امتحان کنید.") : say("Traverse is not connected. Press Done, then connect.", "Traverse متصل نیست. «بستن» را بزنید و متصل شوید."), preferredStyle: .alert)
        a.addAction(UIAlertAction(title: say("OK", "باشه"), style: .default))
        if presentedViewController == nil { present(a, animated: true) }
    }
}
