import AppKit

@main
@MainActor
final class TailnetViewerApp: NSObject, NSApplicationDelegate, NSTableViewDataSource, NSTableViewDelegate {
    private let table = NSTableView()
    private let host = NSTextField()
    private let port = NSTextField(string: "5900")
    private let status = NSTextField(wrappingLabelWithString: "Checking Tailscale…")
    private let result = NSTextField(wrappingLabelWithString: "")
    private lazy var connect = NSButton(title: "Connect with Screen Sharing", target: self, action: #selector(openViewer))
    private lazy var refresh = NSButton(title: "Refresh", target: self, action: #selector(loadPeers))
    private var window: NSWindow?
    private var peers: [Peer] = []

    static func main() {
        let app = NSApplication.shared
        let delegate = TailnetViewerApp()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let outbound = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 680, height: 420),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false
        )
        window = outbound
        outbound.title = "Tailnet Viewer"
        outbound.minSize = NSSize(width: 630, height: 360)

        let menu = NSMenu()
        let appItem = NSMenuItem()
        appItem.submenu = NSMenu()
        appItem.submenu?.addItem(withTitle: "Quit Tailnet Viewer", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        menu.addItem(appItem)
        NSApp.mainMenu = menu

        table.addTableColumn(NSTableColumn(identifier: .init("device")))
        table.headerView = nil
        table.delegate = self
        table.dataSource = self
        table.rowHeight = 28
        table.style = .inset
        let scroll = NSScrollView()
        scroll.documentView = table
        scroll.hasVerticalScroller = true
        scroll.borderType = .bezelBorder
        scroll.widthAnchor.constraint(equalToConstant: 272).isActive = true
        let devices = column([NSTextField(labelWithString: "Devices"), scroll, status, refresh])
        status.preferredMaxLayoutWidth = 272

        host.placeholderString = "Hostname or IP address"
        host.setAccessibilityLabel("Host")
        port.setAccessibilityLabel("VNC port")
        connect.keyEquivalent = "\r"
        let details = column([
            NSTextField(labelWithString: "Remote desktop"), NSTextField(labelWithString: "Host"),
            host, NSTextField(labelWithString: "VNC port"), port, connect, result,
        ])
        result.preferredMaxLayoutWidth = 305
        host.widthAnchor.constraint(greaterThanOrEqualToConstant: 270).isActive = true
        port.widthAnchor.constraint(equalToConstant: 80).isActive = true
        let root = NSStackView(views: [devices, details])
        root.orientation = .horizontal
        root.alignment = .top
        root.spacing = 24
        guard let content = outbound.contentView else { return }
        root.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(root)
        NSLayoutConstraint.activate([
            root.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 20),
            root.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -20),
            root.topAnchor.constraint(equalTo: content.topAnchor, constant: 20),
            root.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -20),
            devices.heightAnchor.constraint(equalTo: root.heightAnchor),
        ])
        outbound.center()
        outbound.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        loadPeers()
    }

    private func column(_ views: [NSView]) -> NSStackView {
        let stack = NSStackView(views: views)
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 10
        return stack
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func numberOfRows(in tableView: NSTableView) -> Int { peers.count }

    func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
        let peer = peers[row]
        let label = NSTextField(labelWithString: "\(peer.name) · \(peer.online ? "Online" : "Offline")")
        label.lineBreakMode = .byTruncatingTail
        return label
    }

    func tableViewSelectionDidChange(_ notification: Notification) {
        guard peers.indices.contains(table.selectedRow) else { return }
        host.stringValue = peers[table.selectedRow].address
        port.stringValue = "5900"
        result.stringValue = ""
    }

    @objc private func loadPeers() {
        refresh.isEnabled = false
        Task {
            defer { refresh.isEnabled = true }
            do {
                let snapshot = try await TailnetStatus.load()
                peers = snapshot.peers
                status.stringValue = snapshot.BackendState == "Running"
                    ? "\(peers.count) tailnet devices"
                    : "Tailscale is \(snapshot.BackendState.lowercased())."
            } catch {
                peers = []
                status.stringValue = error.localizedDescription
            }
            table.reloadData()
        }
    }

    @objc private func openViewer() {
        connect.isEnabled = false
        result.stringValue = "Checking VNC…"
        Task {
            defer { connect.isEnabled = true }
            do {
                let destination = try Destination(host: host.stringValue, port: port.stringValue)
                try await destination.check()
                result.stringValue = NSWorkspace.shared.open(destination.url)
                    ? "VNC responded. Continue in Screen Sharing."
                    : "VNC responded, but macOS could not open Screen Sharing."
            } catch {
                result.stringValue = error.localizedDescription
            }
        }
    }
}
