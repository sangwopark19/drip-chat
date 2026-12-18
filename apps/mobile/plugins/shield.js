const { withMainActivity, withAppDelegate } = require("expo/config-plugins");
const shield = `
  private var privacyCurtain: UIView?
  private var lastProtectedScreen: String?

  // React Native의 testID는 UIView.accessibilityIdentifier에 대응한다.
  private func screenMarker(_ view: UIView) -> String? {
    if view.isHidden || view.alpha == 0 { return nil }
    if let id = view.accessibilityIdentifier, id.hasPrefix("areun-screen-") { return id }
    for child in view.subviews {
      if let marker = screenMarker(child) { return marker }
    }
    return nil
  }

  public override func applicationWillResignActive(_ application: UIApplication) {
    if let window = window, privacyCurtain == nil {
      lastProtectedScreen = screenMarker(window)
      let cover = UIView(frame: window.bounds)
      cover.backgroundColor = .systemBackground
      cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      window.addSubview(cover)
      privacyCurtain = cover
    }
    super.applicationWillResignActive(application)
  }

  // JS가 중단된 채 복귀해도 이전 화면의 표시 세대가 바뀌기 전에는 가림을 유지한다.
  private func releaseCurtainWhenReady() {
    guard let cover = privacyCurtain, let window = window,
          UIApplication.shared.applicationState == .active else { return }
    if let marker = screenMarker(window),
       marker == "areun-screen-covered" || marker != lastProtectedScreen {
      cover.removeFromSuperview()
      privacyCurtain = nil
      return
    }
    window.bringSubviewToFront(cover)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
      self?.releaseCurtainWhenReady()
    }
  }

  public override func applicationDidBecomeActive(_ application: UIApplication) {
    super.applicationDidBecomeActive(application)
    DispatchQueue.main.async { [weak self] in self?.releaseCurtainWhenReady() }
  }`;
module.exports = function withShield(config) {
  withMainActivity(config, (c) => {
    const file = c.modResults;
    if (!file.contents.includes("FLAG_SECURE")) {
      if (!file.contents.includes("super.onCreate(null)")) throw Error("MainActivity");
      file.contents = file.contents.replace(
        "super.onCreate(null)",
        "window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)\n    super.onCreate(null)",
      );
    }
    return c;
  });
  return withAppDelegate(config, (c) => {
    const file = c.modResults;
    const anchor = "var window: UIWindow?";
    const old = file.contents.indexOf("  private var privacyCurtain: UIView?");
    if (old >= 0) {
      const end = file.contents.indexOf("  var reactNativeDelegate:", old);
      if (end < 0) throw Error("AppDelegate");
      file.contents =
        file.contents.slice(0, old) + shield.trimStart().replace(/^private/, "  private") + "\n\n" + file.contents.slice(end);
    } else {
      if (!file.contents.includes(anchor)) throw Error("AppDelegate");
      file.contents = file.contents.replace(anchor, anchor + shield);
    }
    return c;
  });
};
