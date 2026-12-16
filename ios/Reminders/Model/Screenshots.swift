import Foundation
import UIKit
import Vision

/// A labelled web link ("IMDb", "Amazon", "Website").
struct WebLink: Codable, Hashable, Sendable, Identifiable {
    var label: String
    var url: String
    var id: String { url }

    /// Links written in notes: "Amazon: https://…" keeps its label, others are named by site.
    static func inNotes(_ notes: String) -> [WebLink] {
        var seen = Set<String>()
        var out: [WebLink] = []
        let re = #/(?m)(?:^([\w ]{1,30}): )?(https?://[^\s<>"')]+)/#
        for m in notes.matches(of: re) {
            var url = String(m.output.2)
            while let last = url.last, ".,;:!?".contains(last) { url.removeLast() }
            guard !seen.contains(url) else { continue }
            seen.insert(url)
            let label = m.output.1.map { String($0).trimmingCharacters(in: .whitespaces) } ?? siteName(url)
            out.append(WebLink(label: label, url: url))
        }
        return out
    }

    /// The links shown on a reminder's row: its own website ("Recipe" in
    /// Recipes), then every link in its notes (IMDb, Wikipedia, Amazon…).
    static func forRow(url: String?, notes: String, kind: String?) -> [WebLink] {
        var out: [WebLink] = []
        if let u = url, !u.isEmpty {
            let named = siteName(u)
            out.append(WebLink(label: kind == "recipes" ? "Recipe" : named.contains(".") ? "Website" : named, url: u))
        }
        // Each link once: the same page, or a second page on the same site, isn't shown again.
        for l in inNotes(notes) where !out.contains(where: { $0.url == l.url || $0.label == l.label }) && !isSearch(l.url) { out.append(l) }
        return Array(out.prefix(6))
    }

    /// A search page rather than the thing itself (older matches saved these).
    static func isSearch(_ url: String) -> Bool {
        url.contains("goodreads.com/search") || url.contains("imdb.com/find") || url.contains("google.com/search")
    }

    static func siteName(_ url: String) -> String {
        guard var host = URL(string: url)?.host() else { return "Link" }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        if host.hasSuffix("goodreads.com") { return "Goodreads" }
        if host.hasSuffix("wikipedia.org") { return "Wikipedia" }
        if host.hasSuffix("imdb.com") { return "IMDb" }
        if host == "books.google.com" || host == "play.google.com" { return "Google Books" }
        if host.hasSuffix("openlibrary.org") { return "Open Library" }
        if host == "open.spotify.com" { return "Spotify" }
        if host == "music.apple.com" { return "Apple Music" }
        if host == "tv.apple.com" { return "Apple TV" }
        return host
    }
}

/// Reading a screenshot on the phone, then sending it to be sorted.
enum Screenshots {
    /// The text in an image, top to bottom (on-device, nothing leaves the phone).
    static func readText(_ image: UIImage) async -> String {
        guard let cg = image.cgImage else { return "" }
        return await Task.detached(priority: .userInitiated) {
            let req = VNRecognizeTextRequest()
            req.recognitionLevel = .accurate
            req.usesLanguageCorrection = true
            try? VNImageRequestHandler(cgImage: cg, orientation: .up).perform([req])
            return (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
        }.value
    }

    /// JPEG no bigger than the server accepts.
    static func jpeg(_ image: UIImage, maxSide: CGFloat = 2000) -> Data? {
        let s = image.size
        let scale = min(1, maxSide / max(s.width, s.height))
        let size = CGSize(width: (s.width * scale).rounded(), height: (s.height * scale).rounded())
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        let small = UIGraphicsImageRenderer(size: size, format: fmt).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        return small.jpegData(compressionQuality: 0.8)
    }
}

extension API {
    /// Multipart form POST with text fields and one JPEG.
    static func upload(_ path: String, fields: [String: String], jpeg: Data?) async throws -> Data {
        var req = URLRequest(url: baseURL.appending(path: path))
        req.httpMethod = "POST"
        req.setValue("ios", forHTTPHeaderField: "x-client")
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let boundary = "anchor-\(UUID().uuidString)"
        req.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data()
        func add(_ s: String) { body.append(Data(s.utf8)) }
        for (k, v) in fields {
            add("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(k)\"\r\n\r\n\(v)\r\n")
        }
        if let jpeg {
            add("--\(boundary)\r\nContent-Disposition: form-data; name=\"image\"; filename=\"photo.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n")
            body.append(jpeg)
            add("\r\n")
        }
        add("--\(boundary)--\r\n")
        req.httpBody = body
        let data: Data
        let response: URLResponse
        do { (data, response) = try await URLSession.shared.data(for: req) } catch { throw Failure.offline }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { throw Failure.signedOut }
        guard (200..<300).contains(status) else {
            let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            throw Failure.server(msg ?? "Something went wrong (\(status))")
        }
        return data
    }
}

/// A book, movie or show's details line at the top of its notes: "Book · Andy Weir · 2021".
struct MediaHead {
    var kind: String // "book", "movie" or "show"
    var creator: String?
    var year: Int?

    init?(notes: String) {
        let first = notes.split(separator: "\n", omittingEmptySubsequences: false).first.map(String.init)?.trimmingCharacters(in: .whitespaces) ?? ""
        var parts = first.components(separatedBy: " · ")
        switch parts.first {
        case "Book": kind = "book"
        case "Movie": kind = "movie"
        case "TV show": kind = "show"
        case "Music": kind = "music"
        default: return nil
        }
        parts.removeFirst()
        if let last = parts.last, last.count == 4, let y = Int(last) { year = y; parts.removeLast() }
        creator = parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// Books show their author, movies and shows their year.
    var rowLine: String? {
        switch kind {
        case "book": return [creator.map { "by \($0)" }, year.map(String.init)].compactMap { $0 }.joined(separator: " · ")
        case "music": return [creator, year.map(String.init)].compactMap { $0 }.joined(separator: " · ")
        // Movies and shows: the year and the director.
        default: return [year.map(String.init), creator].compactMap { $0 }.joined(separator: " · ")
        }
    }
}

/// What a book or movie is about, from the server.
struct AboutInfo: Decodable {
    var title: String
    var summary: String
    var cover: String?
    var source: WebLink?
    var links: [WebLink]
    /// A Google search for it, for when nothing describes it.
    var search: String?
}
