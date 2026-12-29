import AppKit
import ScreenCaptureKit

// T729415. Only the disposable hosted machine may run this helper. Never ask
// for a permission, interact with a dialog, or fall back to a desktop capture.
@main struct SafariStrip {
    @MainActor static func main() async throws {
        let env = ProcessInfo.processInfo.environment
        guard env["SAFARI_RUNNER"] == "github-hosted", env["GITHUB_ACTIONS"] == "true" else { exit(2) }
        let args = CommandLine.arguments
        if args.count == 2 && args[1] == "appearance-changed" {
            DistributedNotificationCenter.default().postNotificationName(
                Notification.Name("AppleInterfaceThemeChangedNotification"),
                object: nil, userInfo: nil, deliverImmediately: true)
            return
        }
        guard CGPreflightScreenCaptureAccess() else { exit(2) }
        let apps = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.Safari")
        if args.count == 2 && args[1] == "preflight" {
            guard apps.isEmpty else { exit(3) }
            let defaults = UserDefaults.standard.persistentDomain(forName: UserDefaults.globalDomain)
            if let value = defaults?["AppleInterfaceStyle"] {
                guard let style = value as? String, ["Light", "Dark"].contains(style) else { exit(3) }
                print(style)
            } else {
                print("absent")
            }
            return
        }
        guard args.count == 3, args[1].hasPrefix("BN-"), apps.count == 1,
              let safari = apps.first, safari.isActive, let url = safari.bundleURL,
              let version = Bundle(url: url)?.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
              else { exit(4) }

        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        let windows = content.windows.filter {
            $0.windowLayer == 0 && $0.owningApplication?.processID == safari.processIdentifier
                && $0.frame.width > 350 && $0.frame.height > 180
        }
        guard windows.count == 1, let window = windows.first, let title = window.title,
              let scheme = ["Light", "Dark"].first(where: {
                  title == "\(args[1]) one \($0)" || title == "\(args[1]) two \($0)"
              }) else { exit(5) }
        let strip = CGRect(x: window.frame.minX, y: window.frame.minY, width: window.frame.width, height: 128)
        guard let display = content.displays.first(where: { $0.frame.contains(strip) }) else { exit(6) }
        // sourceRect is respected by display filters. Include this window only,
        // so an overlaid dialog or unrelated application cannot enter the PNG.
        let filter = SCContentFilter(display: display, including: [window])
        let config = SCStreamConfiguration()
        config.showsCursor = false
        config.capturesAudio = false
        config.sourceRect = strip.offsetBy(dx: -display.frame.minX, dy: -display.frame.minY)
        let scale = CGFloat(filter.pointPixelScale)
        config.width = Int(strip.width * scale)
        config.height = Int(strip.height * scale)
        let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        guard image.width == config.width, image.height == config.height, safari.isActive,
              let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
              else { exit(7) }
        try png.write(to: URL(fileURLWithPath: args[2]), options: .atomic)
        let json = try JSONSerialization.data(withJSONObject: ["safariVersion": version, "pageScheme": scheme])
        FileHandle.standardOutput.write(json)
    }
}
