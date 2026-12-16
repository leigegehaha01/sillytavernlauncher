import UIKit
import WebKit

final class ViewController: UIViewController, WKScriptMessageHandler {
    private var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0x12 / 255.0, green: 0x0c / 255.0, blue: 0x08 / 255.0, alpha: 1)

        let config = WKWebViewConfiguration()
        let ucc = WKUserContentController()
        ucc.add(self, name: "tavern")
        config.userContentController = ucc
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.backgroundColor = UIColor(red: 0x12 / 255.0, green: 0x0c / 255.0, blue: 0x08 / 255.0, alpha: 1)
        webView.isOpaque = false
        webView.scrollView.backgroundColor = UIColor(red: 0x12 / 255.0, green: 0x0c / 255.0, blue: 0x08 / 255.0, alpha: 1)
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])

        if let url = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "www") {
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else if let url = Bundle.main.url(forResource: "index", withExtension: "html") {
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            webView.loadHTMLString("<h1 style='color:#e5b65b;background:#120c08'>www/index.html 未找到</h1>", baseURL: nil)
        }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    // MARK: - JS Bridge

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "tavern", let body = message.body as? [String: Any] else { return }
        let method = body["method"] as? String ?? ""
        let payload = body["payload"] as? [String: Any] ?? [:]
        let id = body["id"] ?? 0

        switch method {
        case "getStatus":
            respond(id: id, ["ok": true, "state": TavernManager.shared.statusDict()])
        case "startTavern":
            let st = TavernManager.shared.start()
            respond(id: id, ["ok": true, "state": st])
        case "openTavernBrowser":
            let status = TavernManager.shared.statusDict()
            if (status["ready"] as? Bool) != true {
                respond(id: id, ["ok": false, "error": "SillyTavern 尚未就绪，请先启动并等待完成"])
                return
            }
            let url = URL(string: TavernManager.shared.localUrl)!
            DispatchQueue.main.async {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
            respond(id: id, ["ok": true])
        case "openTavernInApp":
            let status = TavernManager.shared.statusDict()
            if (status["ready"] as? Bool) != true {
                respond(id: id, ["ok": false, "error": "SillyTavern 尚未就绪，请先启动并等待完成"])
                return
            }
            openInApp(TavernManager.shared.localUrl)
            respond(id: id, ["ok": true])
        case "openPixelTavern", "openUrl":
            let url = method == "openPixelTavern" ? "https://chat.xstavern.com/" : (payload["url"] as? String ?? "https://chat.xstavern.com/")
            let mode = payload["mode"] as? String ?? "inapp"
            if mode == "external", let u = URL(string: url) {
                DispatchQueue.main.async {
                    UIApplication.shared.open(u, options: [:], completionHandler: nil)
                }
            } else {
                openInApp(url)
            }
            respond(id: id, ["ok": true])
        case "configureApi":
            let res = TavernManager.shared.configureApi(
                baseUrl: payload["baseUrl"] as? String ?? "",
                apiKey: payload["apiKey"] as? String ?? "",
                model: payload["model"] as? String ?? ""
            )
            respond(id: id, res)
        case "exitApp":
            respond(id: id, ["ok": true])
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { exit(0) }
        default:
            respond(id: id, ["ok": false, "error": "未知方法: \(method)"])
        }
    }

    private func openInApp(_ urlString: String) {
        DispatchQueue.main.async {
            guard let url = URL(string: urlString) else { return }
            let page = WebPageViewController(url: url)
            let nav = UINavigationController(rootViewController: page)
            nav.modalPresentationStyle = .fullScreen
            self.present(nav, animated: true)
        }
    }

    private func respond(id: Any, _ response: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: response, options: []),
              let jsonStr = String(data: data, encoding: .utf8) else { return }
        let idText = "\(id)"
        let literal = jsStringLiteral(jsonStr)
        DispatchQueue.main.async { [weak self] in
            self?.webView.evaluateJavaScript("window.__nativeResolve(\(idText), \(literal))", completionHandler: nil)
        }
    }

    private func jsStringLiteral(_ value: String) -> String {
        if let data = try? JSONSerialization.data(withJSONObject: [value], options: []),
           let arr = String(data: data, encoding: .utf8) {
            return String(arr.dropFirst().dropLast())
        }
        return "\"\""
    }
}
