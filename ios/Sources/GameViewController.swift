import LocalAuthentication
import UIKit
import WebKit

/// Shows the games, which are web pages inside the app, and stands guard between the two.
final class GameViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private enum Page: String {
        case front = "crossroads.html"
        case developer = "index.html"
    }

    private var web: WKWebView!
    private var page = Page.front
    private var asking = false
    private lazy var curtain: UIView = {
        let view = UIView(frame: self.view.bounds)
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.backgroundColor = UIColor(red: 0.62, green: 0.86, blue: 1, alpha: 1)
        let label = UILabel(frame: view.bounds)
        label.autoresizingMask = view.autoresizingMask
        label.text = "Crosstown"
        label.textAlignment = .center
        label.textColor = .white
        label.font = .systemFont(ofSize: 54, weight: .black)
        view.addSubview(label)
        return view
    }()

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    // A thumb on the stick near the edge should steer, not leave the app.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.62, green: 0.86, blue: 1, alpha: 1)
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(BundleFiles(), forURLScheme: BundleFiles.scheme)
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.userContentController.add(self, name: "crossroads")
        #if DEBUG
        // Measurements play a game of their own and leave the saved one alone.
        if ProcessInfo.processInfo.arguments.contains("-bench") { configuration.websiteDataStore = .nonPersistent() }
        #endif
        web = WKWebView(frame: view.bounds, configuration: configuration)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.isOpaque = false
        web.backgroundColor = .clear
        #if DEBUG
        web.isInspectable = true
        #endif
        view.addSubview(web)
        show(.front)
        #if DEBUG
        // For tests in the simulator, where there is no face to look at.
        if ProcessInfo.processInfo.arguments.contains("-developer") { show(.developer) }
        #endif
    }

    private func show(_ next: Page) {
        page = next
        UIApplication.shared.isIdleTimerDisabled = true
        web.load(URLRequest(url: URL(string: "\(BundleFiles.scheme)://app/\(next.rawValue)")!))
    }

    // MARK: Between the two games

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        switch message.body as? String {
        case "developer": unlock()
        case "home": show(.front)
        default:
            #if DEBUG
            if let line = message.body as? String, line.hasPrefix("BENCH") {
                let info = ProcessInfo.processInfo
                fputs("\(line) heat \(info.thermalState.rawValue)\(info.isLowPowerModeEnabled ? " LOW POWER" : "")\n", stderr)
            }
            #endif
        }
    }

    /// Only the owner's face opens the other game. The phone's passcode does not: children know it.
    private func unlock() {
        let context = LAContext()
        context.localizedFallbackTitle = ""
        var problem: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &problem) else {
            let text = "Developer mode needs Face ID. Turn it on for Crosstown in the Settings app."
            let alert = UIAlertController(title: "Not available", message: text, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .cancel))
            return present(alert, animated: true)
        }
        asking = true
        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: "Turn on developer mode") { [weak self] passed, _ in
            DispatchQueue.main.async {
                self?.asking = false
                self?.uncover()
                if passed { self?.show(.developer) }
            }
        }
    }

    // MARK: Leaving and coming back

    func cover() {
        guard !asking else { return }
        curtain.frame = view.bounds
        view.addSubview(curtain)
    }

    func uncover() {
        guard curtain.superview != nil else { return }
        UIView.animate(withDuration: 0.25, animations: { self.curtain.alpha = 0 }, completion: { _ in
            self.curtain.removeFromSuperview()
            self.curtain.alpha = 1
        })
    }

    func goHome() {
        guard page == .developer else { return }
        #if DEBUG
        fputs("BENCH stopped: somebody left the app or locked the phone\n", stderr)
        #endif
        // Gives the page a moment to save before it goes.
        web.evaluateJavaScript("window.dispatchEvent(new Event('pagehide'))") { [weak self] _, _ in self?.show(.front) }
    }

    #if DEBUG
    /// Presses Play by itself, and reports what the page has to say, for pictures of the app in the simulator.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if ProcessInfo.processInfo.arguments.contains("-bench") {
            web.evaluateJavaScript("window.addEventListener('error', e => webkit.messageHandlers.crossroads.postMessage('BENCH error ' + e.message)); window.addEventListener('unhandledrejection', e => webkit.messageHandlers.crossroads.postMessage('BENCH error ' + e.reason)); setTimeout(() => document.querySelector('.enter').click(), 2500)")
            return
        }
        guard ProcessInfo.processInfo.arguments.contains("-play") else { return }
        web.evaluateJavaScript("window.addEventListener('error', e => window.__e = e.message); localStorage.setItem('crosstown-settings', JSON.stringify({ fps: true })); setTimeout(() => (document.querySelector('.enter') ?? document.querySelector('.title button')).click(), 2500)")
        Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
            self?.web.evaluateJavaScript("JSON.stringify({ error: window.__e ?? null, fps: document.querySelector('.fps')?.textContent ?? null, text: document.body.innerText.slice(0, 160) })") { value, problem in
                NSLog("PAGE %@", String(describing: value ?? problem ?? "nothing"))
            }
        }
    }
    #endif

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        #if DEBUG
        fputs("BENCH stopped: iOS ended the game\n", stderr)
        #endif
        show(.front)
    }

    /// Nothing outside the app is ever opened in here.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url?.scheme == BundleFiles.scheme ? .allow : .cancel
    }
}

/// Hands the page its files out of the app's own folder. Nothing comes from the network.
final class BundleFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "crossroads"
    private static let types = [
        "html": "text/html; charset=utf-8", "js": "text/javascript", "css": "text/css", "json": "application/json", "wasm": "application/wasm", "glb": "model/gltf-binary", "bin": "application/octet-stream",
        "webp": "image/webp", "jpg": "image/jpeg", "png": "image/png", "hdr": "application/octet-stream", "flac": "audio/flac", "woff2": "font/woff2", "txt": "text/plain",
    ]
    private let root = Bundle.main.resourceURL!.appendingPathComponent("dist", isDirectory: true).standardizedFileURL
    private let queue = DispatchQueue(label: "files", qos: .userInitiated, attributes: .concurrent)
    /// Tasks WebKit has taken back. Answering one of those would crash the app. Only touched on the main thread.
    private var stopped = Set<ObjectIdentifier>()

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        stopped.remove(id)
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        queue.async { [self] in
            let inside = file.path.hasPrefix(root.path + "/")
            let data = inside ? try? Data(contentsOf: file, options: .mappedIfSafe) : nil
            DispatchQueue.main.async { [self] in
                guard stopped.remove(id) == nil else { return }
                guard let data else { return task.didFailWithError(URLError(.fileDoesNotExist)) }
                let type = Self.types[file.pathExtension.lowercased()] ?? "application/octet-stream"
                let headers = ["Content-Type": type, "Content-Length": String(data.count), "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache"]
                task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
                task.didReceive(data)
                task.didFinish()
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        stopped.insert(ObjectIdentifier(task))
    }
}
