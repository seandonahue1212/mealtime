import UIKit
import WebKit

@main final class App: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.rootViewController = MealController()
        window = w
        w.makeKeyAndVisible()
        return true
    }
}

final class MealController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    let base = URL(string:"https://mealtime-supper.netlify.app/")!
    var web: WKWebView!
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        overrideUserInterfaceStyle = .light
        let config = WKWebViewConfiguration()
        for name in ["share","calendar"] { config.userContentController.add(self,name:name) }
        web = WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate = self
        web.translatesAutoresizingMaskIntoConstraints = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsBackForwardNavigationGestures = false
        web.allowsLinkPreview = false
        view.addSubview(web)
        NSLayoutConstraint.activate([web.topAnchor.constraint(equalTo:view.safeAreaLayoutGuide.topAnchor),web.bottomAnchor.constraint(equalTo:view.safeAreaLayoutGuide.bottomAnchor),web.leadingAnchor.constraint(equalTo:view.leadingAnchor),web.trailingAnchor.constraint(equalTo:view.trailingAnchor)])
        web.load(URLRequest(url: base,cachePolicy:.reloadIgnoringLocalCacheData))
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {decisionHandler(.cancel);return}
        if url.host == base.host && url.scheme == "https" {decisionHandler(.allow);return}
        if url.scheme=="https" && navigationAction.navigationType == .linkActivated { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,withError error: Error) {
        if (error as NSError).code == NSURLErrorCancelled {return}
        let alert=UIAlertController(title:"Can’t open Mealtime",message:"Check your connection and try again.",preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"Retry",style:.default){_ in webView.load(URLRequest(url:self.base))})
        present(alert,animated:true)
    }
    func userContentController(_ userContentController: WKUserContentController,didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host==base.host, let text=message.body as? String else {return}
        var items:[Any]=[text]
        if message.name=="calendar" {
            let file=FileManager.default.temporaryDirectory.appendingPathComponent("Mealtime.ics")
            do {try text.write(to:file,atomically:true,encoding:.utf8);items=[file]}catch{return}
        }
        let sheet=UIActivityViewController(activityItems:items,applicationActivities:nil)
        sheet.popoverPresentationController?.sourceView=view
        present(sheet,animated:true)
    }
}
