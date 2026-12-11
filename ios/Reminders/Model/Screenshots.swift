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

    static func siteName(_ url: String) -> String {
        guard var host = URL(string: url)?.host() else { return "Link" }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        if host.hasSuffix("goodreads.com") { return "Goodreads" }
        if host.hasSuffix("wikipedia.org") { return "Wikipedia" }
        if host.hasSuffix("imdb.com") { return "IMDb" }
        if host.hasSuffix("openlibrary.org") { return "Open Library" }
        return host
    }
}

/// Reading a screenshot on the phone, then sending it to be sorted.
enum Screenshots {
    /// The text in an image, top to bottom (on-device, nothing leaves the phone).
    static func readText(_ image: UIImage) async -> String {
        guard let cg = image.cgImage else { return "" }
        return await withCheckedContinuation { cont in
            let req = VNRecognizeTextRequest { req, _ in
                let lines = (req.results as? [VNRecognizedTextObservation] ?? [])
                    .compactMap { $0.topCandidates(1).first?.string }
                cont.resume(returning: lines.joined(separator: "\n"))
            }
            req.recognitionLevel = .accurate
            req.usesLanguageCorrection = true
            DispatchQueue.global(qos: .userInitiated).async {
                do { try VNImageRequestHandler(cgImage: cg, orientation: .up).perform([req]) }
                catch { cont.resume(returning: "") }
            }
        }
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
