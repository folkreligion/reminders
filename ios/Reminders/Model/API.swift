import Foundation
import Security

/// Talks to the same server as the web app. The sign-in token lives in the Keychain.
struct API: Sendable {
    static let baseURL = URL(string: "https://reminders-coral.vercel.app")!

    enum Failure: LocalizedError {
        case signedOut
        case server(String)
        case offline

        var errorDescription: String? {
            switch self {
            case .signedOut: return "You're signed out. Sign in again."
            case .server(let m): return m
            case .offline: return "Couldn't reach the server. Check your connection."
            }
        }
    }

    /// Kept in memory too, so a Keychain hiccup can't sign you out mid-session.
    nonisolated(unsafe) private static var cachedToken: String?

    static var token: String? {
        get {
            if let cachedToken { return cachedToken }
            cachedToken = Keychain.read("session")
            return cachedToken
        }
        set {
            cachedToken = newValue
            if let newValue { Keychain.write("session", newValue) } else { Keychain.delete("session") }
            Keychain.share(newValue)
        }
    }

    /// Lets Share → Anchor (the extension) use this sign-in too; run at launch for older sign-ins.
    static func shareSignIn() { Keychain.share(token) }

    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { dec in
            let s = try dec.singleValueContainer().decode(String.self)
            if let date = parseDate(s) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: dec.codingPath, debugDescription: "Bad date \(s)"))
        }
        return d
    }()

    static func parseDate(_ s: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)
    }

    static func iso(_ d: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: d)
    }

    /// Sends a request; `body` is any JSON-able value (dictionaries may hold NSNull to clear a field).
    @discardableResult
    static func send(_ path: String, method: String = "GET", body: Any? = nil) async throws -> Data {
        var req = URLRequest(url: url(path))
        req.httpMethod = method
        req.setValue("ios", forHTTPHeaderField: "x-client")
        let sentToken = token != nil
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: req)
        } catch {
            throw Failure.offline
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
        // A 401 while signing in is a wrong password, not an expired sign-in.
        if status == 401 && sentToken { throw Failure.signedOut }
        guard (200..<300).contains(status) else {
            throw Failure.server(msg ?? "Something went wrong (\(status))")
        }
        return data
    }

    /// The server address for a path, which may carry a query ("/api/x?q=…", already encoded).
    static func url(_ path: String) -> URL {
        let parts = path.split(separator: "?", maxSplits: 1).map(String.init)
        let u = baseURL.appending(path: parts[0])
        guard parts.count == 2, var c = URLComponents(url: u, resolvingAgainstBaseURL: false) else { return u }
        c.percentEncodedQuery = parts[1]
        return c.url ?? u
    }

    static func get<T: Decodable>(_ type: T.Type, _ path: String, method: String = "GET", body: Any? = nil) async throws -> T {
        try decoder.decode(T.self, from: try await send(path, method: method, body: body))
    }
}

/// Minimal Keychain storage for the sign-in token.
enum Keychain {
    private static let service = "reminders"

    static func write(_ key: String, _ value: String) {
        delete(key)
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
        ]
        let status = SecItemAdd(q as CFDictionary, nil)
        if status != errSecSuccess { print("Keychain write failed: \(status)") }
    }

    static func read(_ key: String) -> String? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// A copy of the sign-in in the Keychain group the Share extension can read.
    static let sharedGroup = "PL398459K4.com.folkreligion.anchor.shared"
    static func share(_ token: String?) {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "reminders.shared",
            kSecAttrAccount as String: "session",
            kSecAttrAccessGroup as String: sharedGroup,
        ]
        SecItemDelete(q as CFDictionary)
        guard let token else { return }
        var add = q
        add[kSecValueData as String] = Data(token.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }

    static func delete(_ key: String) {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
        ]
        SecItemDelete(q as CFDictionary)
    }
}
