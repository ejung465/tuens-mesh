// Tuens Mesh (intro version) — a small Mac app window around the walkway-watch dashboard
// (http://localhost:8765): live view, detection overlays, arm / disarm.
// Build: ./build.sh  (makes "Tuens Mesh.app" and copies it to ~/Applications)
import Cocoa
import WebKit

let dashboardURL = URL(string: "http://localhost:8765/")!

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var retryTimer: Timer?

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        let config = WKWebViewConfiguration()
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1320, height: 820),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "Tuens Mesh"
        window.backgroundColor = NSColor(red: 0.043, green: 0.051, blue: 0.063, alpha: 1)
        window.contentView = webView
        window.setFrameAutosaveName("TuensMeshMain")
        if !window.setFrameUsingName("TuensMeshMain") { window.center() }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        load()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    // High alert runs `open -a "Tuens Mesh"`: bring the live view to the front
    // even if the window was minimized or the app hidden.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        bringToFront()
        return true
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        if window.isMiniaturized { bringToFront() }
    }

    func bringToFront() {
        NSApp.unhide(nil)
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        // Close any open clip so the live view is what's showing.
        webView.evaluateJavaScript("typeof closeModal === 'function' && closeModal()", completionHandler: nil)
    }

    @objc func load() {
        retryTimer?.invalidate()
        webView.load(URLRequest(url: dashboardURL, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    // Watcher not running yet (e.g. right after login): show a note and retry.
    func showOffline() {
        let html = """
        <html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b0d10;color:#8b95a3;
        font:15px -apple-system,system-ui;text-align:center"><div><div style="color:#e8ebef;font-size:18px;
        font-weight:600;margin-bottom:6px">Tuens Mesh watcher isn't reachable</div>Retrying every few seconds…</div></body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
        retryTimer?.invalidate()
        retryTimer = Timer.scheduledTimer(withTimeInterval: 4, repeats: false) { [weak self] _ in self?.load() }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showOffline()
    }

    // Snapshot links (target=_blank) open in the default browser.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    // JavaScript confirm() (used by "Disarm?")
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "Disarm")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    @objc func showAbout() {
        let credits = NSAttributedString(
            string: "Intro version: live view, person / pet / car detection, zone alerts, incident clips, arm / disarm.\n\nMore features and a more complete security system are coming soon.",
            attributes: [.font: NSFont.systemFont(ofSize: 11), .foregroundColor: NSColor.secondaryLabelColor])
        NSApp.orderFrontStandardAboutPanel(options: [.applicationName: "Tuens Mesh",
                                                     .applicationVersion: "Intro (1.0)", .credits: credits])
        NSApp.activate(ignoringOtherApps: true)
    }

    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem()
        main.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About Tuens Mesh", action: #selector(showAbout), keyEquivalent: "").target = self
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Reload", action: #selector(load), keyEquivalent: "r").target = self
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Tuens Mesh", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        let windowItem = NSMenuItem()
        main.addItem(windowItem)
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowItem.submenu = windowMenu
        NSApp.mainMenu = main
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
