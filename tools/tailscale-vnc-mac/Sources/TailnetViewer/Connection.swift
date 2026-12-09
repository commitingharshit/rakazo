import Foundation
import Network

struct Peer: Identifiable {
    let id: String
    let name: String
    let address: String
    let online: Bool
}

struct TailnetStatus: Decodable {
    let BackendState: String
    let nodes: [String: Node]?

    enum CodingKeys: String, CodingKey {
        case BackendState
        case nodes = "Peer"
    }

    struct Node: Decodable {
        let ID: String?
        let HostName: String
        let TailscaleIPs: [String]?
        let Online: Bool
    }

    var peers: [Peer] {
        (nodes ?? [:]).compactMap { key, node in
            guard let address = node.TailscaleIPs?.first(where: {
                IPv4Address($0) != nil || IPv6Address($0) != nil
            }) else { return nil }
            return Peer(
                id: node.ID ?? key, name: node.HostName, address: address, online: node.Online
            )
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    static func load() async throws -> Self {
        try await Task.detached {
            let candidates = [
                "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
                "/opt/homebrew/bin/tailscale",
                "/usr/local/bin/tailscale",
            ]
            guard let executable = candidates.first(where: FileManager.default.isExecutableFile)
            else { throw ConnectionError.missingTailscale }

            let process = Process()
            let output = Pipe()
            process.executableURL = URL(fileURLWithPath: executable)
            process.arguments = ["status", "--json"]
            process.standardOutput = output
            process.standardError = FileHandle.nullDevice
            try process.run()
            let deadline = DispatchWorkItem {
                if process.isRunning { process.terminate() }
            }
            DispatchQueue.global().asyncAfter(deadline: .now() + 5, execute: deadline)
            defer { deadline.cancel() }
            let data = output.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            guard process.terminationStatus == 0 else { throw ConnectionError.statusUnavailable }
            return try JSONDecoder().decode(Self.self, from: data)
        }.value
    }
}

enum ConnectionError: LocalizedError {
    case missingTailscale, statusUnavailable, invalidAddress, noGreeting, timeout

    var errorDescription: String? {
        switch self {
        case .missingTailscale: return "Install or open Tailscale on this Mac."
        case .statusUnavailable: return "Tailscale status is unavailable. Check the Tailscale app and refresh."
        case .invalidAddress: return "Enter an IP address or hostname and a port from 1 to 65535."
        case .noGreeting: return "The endpoint did not offer a VNC session."
        case .timeout: return "No VNC greeting arrived before the connection timed out."
        }
    }
}

struct Destination {
    let host: String
    let port: UInt16

    init(host: String, port: String) throws {
        let host = host.trimmingCharacters(in: .whitespacesAndNewlines)
        let hostname = host.range(
            of: #"^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.?$"#,
            options: .regularExpression
        ) != nil
        guard IPv4Address(host) != nil || IPv6Address(host) != nil || hostname,
              let port = UInt16(port), port > 0 else { throw ConnectionError.invalidAddress }
        self.host = host
        self.port = port
    }

    var url: URL {
        var url = URLComponents()
        url.scheme = "vnc"
        url.host = IPv6Address(host) == nil ? host : "[\(host)]"
        url.port = Int(port)
        return url.url!
    }

    static func isGreeting(_ data: Data) -> Bool {
        guard data.count == 12, let greeting = String(data: data, encoding: .ascii) else {
            return false
        }
        return greeting.range(of: #"^RFB [0-9]{3}\.[0-9]{3}\n$"#, options: .regularExpression) != nil
    }

    func check() async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            let queue = DispatchQueue(label: "vnc-greeting")
            let connection = NWConnection(
                host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port)!, using: .tcp
            )
            let probe = GreetingProbe(connection: connection, continuation: continuation)
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    connection.receive(minimumIncompleteLength: 12, maximumLength: 12) { data, _, _, error in
                        if let error { probe.finish(.failure(error)) }
                        else if let data, Self.isGreeting(data) { probe.finish(.success(())) }
                        else { probe.finish(.failure(ConnectionError.noGreeting)) }
                    }
                case .failed(let error):
                    probe.finish(.failure(error))
                default:
                    break
                }
            }
            queue.asyncAfter(deadline: .now() + 5) { probe.finish(.failure(ConnectionError.timeout)) }
            connection.start(queue: queue)
        }
    }
}

private final class GreetingProbe: @unchecked Sendable {
    let connection: NWConnection
    var continuation: CheckedContinuation<Void, Error>?

    init(connection: NWConnection, continuation: CheckedContinuation<Void, Error>) {
        self.connection = connection
        self.continuation = continuation
    }

    // Network callbacks and the deadline arrive on the same serial queue.
    func finish(_ result: Result<Void, Error>) {
        guard let continuation else { return }
        self.continuation = nil
        connection.stateUpdateHandler = nil
        connection.cancel()
        continuation.resume(with: result)
    }
}
