import Foundation

@main
struct ConnectionSmoke {
    static func main() async throws {
        precondition(Destination.isGreeting(Data("RFB 003.008\n".utf8)))
        precondition(!Destination.isGreeting(Data("HTTP/1.1 200".utf8)))
        precondition(!Destination.isGreeting(Data("RFB 003.008".utf8)))
        precondition((try? Destination(host: "user@server", port: "5900")) == nil)
        precondition((try? Destination(host: "server/path", port: "5900")) == nil)
        precondition((try? Destination(host: "server", port: "0")) == nil)

        let ipv6 = try Destination(host: "fd7a::1", port: "5901")
        precondition(ipv6.url.absoluteString == "vnc://[fd7a::1]:5901")
        let dns = try Destination(host: "example.test", port: "5901")
        precondition(dns.url.absoluteString == "vnc://example.test:5901")

        let fixture = Data("""
        {"BackendState":"Running","Peer":{
          "key-a":{"ID":"node-a","HostName":"Server","TailscaleIPs":["100.64.0.1"],"Online":false},
          "key-b":{"HostName":"Unaddressed","Online":true}
        }}
        """.utf8)
        let status = try JSONDecoder().decode(TailnetStatus.self, from: fixture)
        precondition(status.peers.map(\.id) == ["node-a"])
        precondition(status.peers.first?.online == false)

        let arguments = CommandLine.arguments
        if arguments.count == 3 {
            let accepted = try Destination(host: "127.0.0.1", port: arguments[1])
            try await accepted.check()
            let rejected = try Destination(host: "127.0.0.1", port: arguments[2])
            do {
                try await rejected.check()
                preconditionFailure("Accepted an HTTP greeting as VNC")
            } catch ConnectionError.noGreeting {
                print("Live loopback VNC and HTTP checks passed")
            }
        }
        print("Connection checks passed")
    }
}
