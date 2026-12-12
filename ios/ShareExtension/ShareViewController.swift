import SwiftUI
import UIKit
import UniformTypeIdentifiers
import Vision

/// Share → Anchor: a web page, photos or text from any app. Web pages are
/// looked up (a book, movie, show, album, something to buy, or a website)
/// and photos are read on the phone, then filed in Media like in the app.
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let model = ShareModel(items: (extensionContext?.inputItems as? [NSExtensionItem]) ?? [])
        model.finish = { [weak self] in self?.extensionContext?.completeRequest(returningItems: nil) }
        let host = UIHostingController(rootView: ShareView(model: model))
        addChild(host)
        host.view.translatesAutoresizingMaskIntoConstraints = false
        host.view.backgroundColor = .clear
        view.addSubview(host.view)
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            host.view.topAnchor.constraint(equalTo: view.topAnchor),
            host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        host.didMove(toParent: self)
        Task { await model.load() }
    }
}

@MainActor
@Observable
final class ShareModel {
    let items: [NSExtensionItem]
    var finish: () -> Void = {}
    var url: URL?
    var text = ""
    var images: [UIImage] = []
    var note = ""
    var status = ""
    var loading = true
    var busy = false
    var done = false
    var failed = false

    init(items: [NSExtensionItem]) { self.items = items }

    var signedIn: Bool { ShareAPI.token != nil }

    /// What was shared: the page's address, the photos, or the text.
    func load() async {
        defer { loading = false }
        for item in items {
            for p in item.attachments ?? [] {
                if p.hasItemConformingToTypeIdentifier(UTType.url.identifier), url == nil {
                    if let u = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, !u.isFileURL { url = u }
                    else if let u = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL, u.isFileURL,
                            let d = try? Data(contentsOf: u), let img = UIImage(data: d) { images.append(img) }
                } else if p.hasItemConformingToTypeIdentifier(UTType.image.identifier), images.count < 5 {
                    let got = try? await p.loadItem(forTypeIdentifier: UTType.image.identifier)
                    if let img = got as? UIImage { images.append(img) }
                    else if let u = got as? URL, let d = try? Data(contentsOf: u), let img = UIImage(data: d) { images.append(img) }
                    else if let d = got as? Data, let img = UIImage(data: d) { images.append(img) }
                } else if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier), text.isEmpty {
                    if let t = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String { text = t }
                }
            }
            if text.isEmpty, let t = item.attributedContentText?.string { text = t }
        }
        // Text with a link in it ("Check this out https://…"): use the link.
        if url == nil, let m = text.firstMatch(of: #/https?://\S+/#) { url = URL(string: String(m.output)) }
    }

    func send() async {
        guard !busy else { return }
        busy = true
        failed = false
        defer { busy = false }
        do {
            var added: [String] = []
            if !images.isEmpty {
                for (i, img) in images.enumerated() {
                    status = images.count > 1 ? "Reading photo \(i + 1) of \(images.count)…" : "Reading the photo…"
                    let words = await ShareAPI.readText(img)
                    status = "Looking it up…"
                    added.append(try await ShareAPI.photo(img, text: note, imageText: words))
                }
            } else if url != nil || !text.isEmpty || !note.isEmpty {
                status = url != nil ? "Reading the page…" : "Adding…"
                added.append(try await ShareAPI.share(url: url?.absoluteString, text: [note, url == nil ? text : ""].filter { !$0.isEmpty }.joined(separator: " ")))
            }
            status = added.count == 1 ? added[0] : "Added \(added.count) to Anchor"
            done = true
            try? await Task.sleep(for: .seconds(1.4))
            finish()
        } catch {
            status = error.localizedDescription
            failed = true
        }
    }
}

struct ShareView: View {
    @Bindable var model: ShareModel
    private let tide = Color(red: 0.06, green: 0.55, blue: 0.55)

    var body: some View {
        NavigationStack {
            Form {
                if !model.signedIn {
                    Section {
                        Label("Open Anchor and sign in first, then share again.", systemImage: "person.crop.circle.badge.exclamationmark")
                    }
                } else if model.loading {
                    ProgressView()
                } else {
                    Section {
                        if !model.images.isEmpty {
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack {
                                    ForEach(Array(model.images.enumerated()), id: \.offset) { _, img in
                                        Image(uiImage: img).resizable().scaledToFill()
                                            .frame(width: 70, height: 100)
                                            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                                    }
                                }
                            }
                            Text("Books, movies and shows are looked up and filed in Media.")
                                .font(.footnote).foregroundStyle(.secondary)
                        } else if let u = model.url {
                            Label(u.host() ?? u.absoluteString, systemImage: "link")
                            Text("A book, movie, show or album goes to its Media section with its cover and links; a product to Things to buy; anything else to Websites.")
                                .font(.footnote).foregroundStyle(.secondary)
                        } else if !model.text.isEmpty {
                            Text(model.text).lineLimit(4)
                        } else {
                            Text("Nothing to add from here.").foregroundStyle(.secondary)
                        }
                        TextField(model.images.isEmpty && model.url == nil ? "Note or #list (optional)" : "#list or a note (optional)", text: $model.note)
                    }
                    if !model.status.isEmpty {
                        Section {
                            HStack(spacing: 8) {
                                if model.done { Image(systemName: "checkmark.circle.fill").foregroundStyle(tide) }
                                else if model.failed { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange) }
                                else { ProgressView() }
                                Text(model.status)
                            }
                        }
                    }
                }
            }
            .navigationTitle("Add to Anchor")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { model.finish() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(model.failed ? "Try again" : "Add") { Task { await model.send() } }
                        .bold()
                        .disabled(!model.signedIn || model.loading || model.busy || model.done
                                  || (model.images.isEmpty && model.url == nil && model.text.isEmpty && model.note.isEmpty))
                }
            }
        }
        .tint(tide)
    }
}

/// The extension's own small connection to the server (the app's code isn't shared with it).
enum ShareAPI {
    static let baseURL = URL(string: "https://reminders-coral.vercel.app")!
    static let group = "PL398459K4.com.folkreligion.anchor.shared"

    /// The sign-in the app keeps in the shared Keychain group.
    static var token: String? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "reminders.shared",
            kSecAttrAccount as String: "session",
            kSecAttrAccessGroup as String: group,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    struct Failure: LocalizedError {
        var message: String
        var errorDescription: String? { message }
    }

    private struct Result: Decodable {
        struct R: Decodable { var title: String }
        var reminder: R
        var `where`: String
    }

    private static func run(_ req: URLRequest) async throws -> String {
        var req = req
        req.setValue("ios", forHTTPHeaderField: "x-client")
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        req.timeoutInterval = 40
        let data: Data
        let response: URLResponse
        do { (data, response) = try await URLSession.shared.data(for: req) } catch { throw Failure(message: "Couldn't reach Anchor. Check your connection.") }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { throw Failure(message: "Open Anchor and sign in again.") }
        guard (200..<300).contains(status) else {
            let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            throw Failure(message: msg ?? "Something went wrong (\(status))")
        }
        let r = try JSONDecoder().decode(Result.self, from: data)
        return "Added “\(r.reminder.title)” to \(r.where)"
    }

    static func share(url: String?, text: String) async throws -> String {
        var req = URLRequest(url: baseURL.appending(path: "/api/reminders/share"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body: [String: Any] = ["text": text]
        if let url { body["url"] = url }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        return try await run(req)
    }

    static func photo(_ image: UIImage, text: String, imageText: String) async throws -> String {
        var req = URLRequest(url: baseURL.appending(path: "/api/reminders/photo"))
        req.httpMethod = "POST"
        let boundary = "anchor-\(UUID().uuidString)"
        req.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data()
        func add(_ s: String) { body.append(Data(s.utf8)) }
        for (k, v) in ["text": text, "imageText": String(imageText.prefix(20_000))] {
            add("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(k)\"\r\n\r\n\(v)\r\n")
        }
        if let jpeg = jpeg(image) {
            add("--\(boundary)\r\nContent-Disposition: form-data; name=\"image\"; filename=\"photo.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n")
            body.append(jpeg)
            add("\r\n")
        }
        add("--\(boundary)--\r\n")
        req.httpBody = body
        return try await run(req)
    }

    /// The words in a photo, read on the phone.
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

    /// Small enough to send (extensions have little memory to spare).
    static func jpeg(_ image: UIImage, maxSide: CGFloat = 1600) -> Data? {
        let s = image.size
        let scale = min(1, maxSide / max(s.width, s.height))
        let size = CGSize(width: (s.width * scale).rounded(), height: (s.height * scale).rounded())
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        return UIGraphicsImageRenderer(size: size, format: fmt).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
            .jpegData(compressionQuality: 0.8)
    }
}
