// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "TailnetViewer",
    platforms: [.macOS(.v13)],
    products: [.executable(name: "TailnetViewer", targets: ["TailnetViewer"])],
    targets: [
        .executableTarget(name: "TailnetViewer"),
    ]
)
