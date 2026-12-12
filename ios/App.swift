import UIKit
import WebKit

@main
final class App: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        configurationForConnecting session: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: "Mealtime", sessionRole: session.role)
        configuration.delegateClass = MealScene.self
        return configuration
    }
}

final class MealScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = MealController()
        self.window = window
        window.makeKeyAndVisible()
    }
}

final class MealController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private let base = URL(string: "https://mealtime-supper.netlify.app/")!
    private let cherry = UIColor(red: 197/255, green: 38/255, blue: 60/255, alpha: 1)
    private var web: WKWebView!
    private let launchLogo = UILabel()
    private let state = UIStackView()
    private let status = UILabel()
    private let retry = UIButton(type: .system)
    private let selection = UISelectionFeedbackGenerator()
    private let press = UIImpactFeedbackGenerator(style: .soft)
    private let confirmation = UINotificationFeedbackGenerator()
    private var timeout: DispatchWorkItem?
    private var lastURL: URL?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        view.tintColor = cherry
        overrideUserInterfaceStyle = .light

        let config = WKWebViewConfiguration()
        let controller = config.userContentController
        for name in ["share", "calendar", "feedback", "ready"] {
            controller.add(self, name: name)
        }
        // The first meaningful screen can arrive after WebKit finishes its navigation.
        let observer = WKUserScript(source: """
            (() => {
              const root = document.getElementById('app')
              if (!root) return
              const check = () => {
                if (!root.querySelector('button, input, a')) return
                observer.disconnect()
                window.webkit.messageHandlers.ready.postMessage('ready')
              }
              const observer = new MutationObserver(check)
              observer.observe(root, {subtree:true, childList:true})
              check()
            })()
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        controller.addUserScript(observer)
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.indicatorStyle = .black
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        web.scrollView.bouncesZoom = false
        web.allowsBackForwardNavigationGestures = false
        web.allowsLinkPreview = false
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)

        // Keep the opening wordmark aligned with the home masthead.
        launchLogo.translatesAutoresizingMaskIntoConstraints = false
        launchLogo.attributedText = NSAttributedString(string: "mealtime", attributes: [
            .font: UIFont(name: "Georgia-BoldItalic", size: 30) ?? .italicSystemFont(ofSize: 30),
            .foregroundColor: UIColor(red: 191/255, green: 35/255, blue: 59/255, alpha: 1),
            .kern: -1.4
        ])
        launchLogo.accessibilityTraits.insert(.header)
        view.addSubview(launchLogo)
        status.font = .preferredFont(forTextStyle: .body)
        status.adjustsFontForContentSizeCategory = true
        status.textAlignment = .center
        status.numberOfLines = 0
        retry.configuration = .filled()
        retry.configuration?.cornerStyle = .capsule
        retry.configuration?.title = "Try again"
        retry.addAction(UIAction { [weak self] _ in self?.open() }, for: .touchUpInside)

        state.translatesAutoresizingMaskIntoConstraints = false
        state.axis = .vertical
        state.alignment = .center
        state.spacing = 18
        [status, retry].forEach(state.addArrangedSubview)
        view.addSubview(state)
        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            launchLogo.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 22),
            launchLogo.centerYAnchor.constraint(equalTo: guide.topAnchor, constant: 36),
            web.topAnchor.constraint(equalTo: guide.topAnchor),
            // The page paints to the edge and insets its controls above the home indicator.
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
            state.centerYAnchor.constraint(equalTo: guide.centerYAnchor),
            state.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 30),
            state.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -30),
            retry.heightAnchor.constraint(greaterThanOrEqualToConstant: 48),
            retry.widthAnchor.constraint(greaterThanOrEqualToConstant: 154)
        ])
        open()
    }

    private func open() {
        timeout?.cancel()
        web.alpha = 0
        web.accessibilityElementsHidden = true
        launchLogo.isHidden = lastURL != nil
        state.isHidden = false
        status.isHidden = true
        retry.isHidden = true
        let expiry = DispatchWorkItem { [weak self] in self?.showRetry() }
        timeout = expiry
        DispatchQueue.main.asyncAfter(deadline: .now() + 25, execute: expiry)
        web.load(URLRequest(url: lastURL ?? base, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    private func showRetry() {
        timeout?.cancel()
        web.alpha = 0
        web.accessibilityElementsHidden = true
        launchLogo.isHidden = true
        state.isHidden = false
        status.text = "We couldn’t load your meals. Check your connection and try again."
        status.isHidden = false
        retry.isHidden = false
        UIAccessibility.post(notification: .screenChanged, argument: status)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if url.host == base.host && url.scheme == "https" && url.port == nil {
            if action.targetFrame?.isMainFrame == true { lastURL = url }
            decisionHandler(.allow)
            return
        }
        if url.scheme == "https" && action.navigationType == .linkActivated {
            UIApplication.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showRetry() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showRetry() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView.url?.host == base.host { lastURL = webView.url }
        open()
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == base.host,
              let text = message.body as? String else { return }
        switch message.name {
        case "ready":
            timeout?.cancel()
            launchLogo.isHidden = true
            state.isHidden = true
            web.accessibilityElementsHidden = false
            UIView.animate(withDuration: UIAccessibility.isReduceMotionEnabled ? 0 : 0.18) {
                self.web.alpha = 1
            } completion: { [weak self] finished in
                guard finished, let self, self.web.window != nil else { return }
                #if DEBUG
                FileHandle.standardError.write(Data("Mealtime: first interactive screen visible\n".utf8))
                #endif
            }
            return
        case "feedback":
            switch text {
            case "prepare": press.prepare()
            case "impact": press.impactOccurred(intensity: 0.6)
            case "selection": selection.selectionChanged()
            case "success": confirmation.notificationOccurred(.success)
            default: break
            }
            return
        case "share", "calendar":
            break
        default:
            return
        }
        var items: [Any] = [text]
        if message.name == "calendar" {
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("Meal.ics")
            do {
                try text.write(to: file, atomically: true, encoding: .utf8)
                items = [file]
            } catch { return }
        }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        present(sheet, animated: true)
    }
}
