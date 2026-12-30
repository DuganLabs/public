import AppKit
import CoreServices
import ScreenCaptureKit

// T729415. Only the disposable hosted machine may run this helper. Never ask
// for a permission, interact with a dialog, or fall back to a desktop capture.
@main struct SafariStrip {
    // Ask only whether this isolated process already has permission. Never
    // request access or address another app if authorization is unavailable.
    static func maySetStyle() async -> Bool {
        await Task.detached {
            let target = NSAppleEventDescriptor(bundleIdentifier: "com.apple.systemevents")
            return AEDeterminePermissionToAutomateTarget(target.aeDesc, typeWildCard, typeWildCard, false) == noErr
        }.value
    }

    @MainActor static func main() async throws {
        let env = ProcessInfo.processInfo.environment
        guard env["SAFARI_RUNNER"] == "github-hosted", env["GITHUB_ACTIONS"] == "true" else { exit(2) }
        let args = CommandLine.arguments
        guard CGPreflightScreenCaptureAccess() else { exit(2) }
        if args.count == 2 && args[1] == "effective" {
            let appearance = NSApplication.shared.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua])
            print(appearance == .darkAqua ? "Dark" : "Light")
            return
        }
        if args.count == 3 && args[1] == "set-style" {
            guard ["Light", "Dark"].contains(args[2]), await maySetStyle() else {
                print("unavailable")
                return
            }
            let value = args[2] == "Dark" ? "true" : "false"
            let source = "tell application \"System Events\" to tell appearance preferences to set dark mode to " + value
            var failure: NSDictionary?
            guard let script = NSAppleScript(source: source) else { exit(2) }
            script.executeAndReturnError(&failure)
            print(failure == nil ? "applied" : "unavailable")
            return
        }
        if args.count == 2 && args[1] == "appearance-changed" {
            DistributedNotificationCenter.default().postNotificationName(
                Notification.Name("AppleInterfaceThemeChangedNotification"),
                object: nil, userInfo: nil, deliverImmediately: true)
            return
        }
        let apps = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.Safari")
        if args.count == 2 && args[1] == "preflight" {
            guard apps.isEmpty else { exit(3) }
            let defaults = UserDefaults.standard.persistentDomain(forName: UserDefaults.globalDomain)
            // An automatically scheduled appearance cannot safely be restored
            // by a fixed light/dark setting.
            guard (defaults?["AppleInterfaceStyleSwitchesAutomatically"] as? Bool) != true else { exit(3) }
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
