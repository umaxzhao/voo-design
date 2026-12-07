import AppKit
import Foundation
import WebKit

func report(_ message: String) {
    FileHandle.standardError.write(Data((message + "\n").utf8))
}

let arguments = CommandLine.arguments
// The exporting process can leave its WebKit networking helper alive briefly.
// Run cleanup in a fresh process after export exits, using only the caller's
// per-export UUID. The caller invokes it on both success and cancellation.
@available(macOS 14.0, *)
func cleanStore(_ id: UUID) -> Never {
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    // Initialize WebKit's main run loop before its asynchronous class APIs.
    // This scratch view has no association with any persistent profile.
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    let bootstrap = WKWebView(frame: .zero, configuration: config)
    let deadline = DispatchTime.now() + .seconds(12)
    func attempt() {
        WKWebsiteDataStore.fetchAllDataStoreIdentifiers { ids in
            guard ids.contains(id) else { exit(0) }
            WKWebsiteDataStore.remove(forIdentifier: id) { error in
                if DispatchTime.now() >= deadline {
                    report("Could not remove export store " + id.uuidString + ": " + (error?.localizedDescription ?? "timed out"))
                    exit(1)
                }
                // A successful remove is also verified by enumerating again.
                DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(200)) { attempt() }
            }
        }
    }
    DispatchQueue.main.async { attempt() }
    DispatchQueue.main.asyncAfter(deadline: deadline + .seconds(1)) {
        report("Timed out verifying removal of export store " + id.uuidString)
        exit(1)
    }
    withExtendedLifetime(bootstrap) { app.run() }
    exit(1)
}

if arguments.count == 3, arguments[1] == "--cleanup", let id = UUID(uuidString: arguments[2]) {
    if #available(macOS 14.0, *) { cleanStore(id) }
    report("Isolated canvas export requires macOS 14 or newer.")
    exit(2)
}

guard arguments.count == 4,
      let entry = URL(string: arguments[1]),
      entry.scheme == "http", entry.host == "127.0.0.1", let port = entry.port,
      port > 0, port <= 65535, entry.user == nil, entry.password == nil,
      let token = entry.fragment, token.count >= 32,
      let seconds = Double(arguments[2]), seconds.isFinite, seconds > 0,
      let exportStore = UUID(uuidString: arguments[3]) else {
    report("Usage: export-webkit <loopback export URL with token fragment> <timeout in seconds> <UUID>")
    exit(2)
}

final class ExportHost: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    private let entry: URL
    private let port: Int
    private let token: String
    private let seconds: Double
    private var isDetail: Bool {
        URLComponents(url: entry, resolvingAgainstBaseURL: false)?.queryItems?.contains(
            where: { $0.name == "gpui-detail" && $0.value == "1" }) == true
    }

    init(entry: URL, port: Int, token: String, seconds: Double, storeID: UUID) {
        self.entry = entry
        self.port = port
        self.token = token
        self.seconds = seconds
        self.storeID = storeID
    }
    private var window: NSPanel?
    private var web: WKWebView?
    private var watchdog: DispatchWorkItem?
    private(set) var result: Int32 = 1
    private var finished = false
    private let storeID: UUID

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        // WebKit's memory-only stores can reject Blob records in IndexedDB.
        // A unique store preserves the normal editor import path without sharing user state.
        guard #available(macOS 14.0, *) else {
            finish(2, "Isolated canvas export requires macOS 14 or newer.")
            return
        }
        config.websiteDataStore = WKWebsiteDataStore(forIdentifier: storeID)
        config.userContentController.add(self, name: "vooExport")
        let size = NSSize(width: 1440, height: 1000)
        let frame = NSRect(origin: NSPoint(x: 40, y: 45), size: size)
        let panel = NSPanel(contentRect: frame, styleMask: [.titled, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.title = "VOO canvas export"
        panel.ignoresMouseEvents = true
        panel.hidesOnDeactivate = false
        let view = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: config)
        view.navigationDelegate = self
        panel.contentView = view
        if isDetail { panel.alphaValue = 0 }
        panel.orderBack(nil)
        self.window = panel
        self.web = view

        let timer = DispatchWorkItem { [weak self] in self?.finish(124, "Canvas export timed out.") }
        watchdog = timer
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: timer)
        view.load(URLRequest(url: entry))
    }

    func finish(_ status: Int32, _ message: String? = nil) {
        if finished { return }
        finished = true
        result = status
        if let message { report(message) }
        watchdog?.cancel()
        web?.navigationDelegate = nil
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "vooExport")
        web?.stopLoading()
        window?.orderOut(nil)
        window?.contentView = nil
        web = nil
        window = nil
        DispatchQueue.main.async { NSApp.terminate(nil) }
    }

    // The export page may use workers for parsing. Top-level/frame navigations
    // stay on the ephemeral local server. Only its originating main document can finish the job.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme == "http",
              url.host == entry.host, url.port == port, action.targetFrame != nil
        else {
            decisionHandler(.cancel)
            if action.targetFrame?.isMainFrame == true { finish(1, "Unexpected navigation during canvas export.") }
            return
        }
        decisionHandler(.allow)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let frame = message.frameInfo
        guard message.webView === web, frame.isMainFrame, frame.securityOrigin.protocol == "http",
              frame.securityOrigin.host == entry.host, frame.securityOrigin.port == port,
              let body = message.body as? [String: Any], body["token"] as? String == token
        else { return }
        switch body["status"] as? String {
        case "ready" where isDetail: watchdog?.cancel()
        case "done": finish(0)
        case "error": finish(1, "Canvas export failed: " + (body["message"] as? String ?? "unknown error"))
        default: break
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation nav: WKNavigation!, withError error: Error) {
        finish(1, "Canvas export navigation failed: " + error.localizedDescription)
    }
    func webView(_ webView: WKWebView, didFail nav: WKNavigation!, withError error: Error) {
        finish(1, "Canvas export navigation failed: " + error.localizedDescription)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        finish(1, "WebKit content process exited during canvas export.")
    }

    func applicationWillTerminate(_ notification: Notification) {
        // NSApplication terminates the process itself, so code after run() is not sufficient.
        exit(result)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let host = ExportHost(entry: entry, port: port, token: token, seconds: seconds, storeID: exportStore)
app.delegate = host
// Release the window and
// message handlers as on completion when the parent CLI asks the helper to exit.
let interrupts: [DispatchSourceSignal] = [SIGTERM, SIGINT].map { code in
    signal(code, SIG_IGN)
    let source = DispatchSource.makeSignalSource(signal: code, queue: .main)
    source.setEventHandler { host.finish(128 + code) }
    source.resume()
    return source
}
app.run()
exit(host.result)
