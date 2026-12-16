import SwiftUI
import PhotosUI

/// A book, movie, show or album found by the title search, to pick from.
struct MediaMatch: Codable, Hashable, Identifiable, Sendable {
    var title: String
    var creator: String?
    var year: Int?
    var kind: String
    var links: [WebLink]
    var cover: String?
    /// A movie's release day (YYYY-MM-DD), when known.
    var release: String?

    var id: String { "\(kind)|\(title)|\(creator ?? "")|\(year ?? 0)|\(cover ?? "")" }

    var mediaKind: MediaKind { MediaKind(rawValue: kind) ?? .book }

    /// "Book · Andy Weir · 2021"
    var details: String {
        [mediaKind.label, creator, year.map(String.init)].compactMap { $0 }.joined(separator: " · ")
    }

    var json: [String: Any] {
        [
            "title": title,
            "creator": (creator as Any?) ?? NSNull(),
            "year": (year as Any?) ?? NSNull(),
            "kind": kind,
            "cover": (cover as Any?) ?? NSNull(),
            "release": (release as Any?) ?? NSNull(),
            "links": links.map { ["label": $0.label, "url": $0.url] },
        ]
    }
}

/// A book/movie's notes, taken apart: the details line and its links (which
/// get their own boxes), and what you wrote yourself.
struct MediaNotes {
    var kind: MediaKind
    var creator: String
    var year: Int?
    var links: [WebLink]
    var rest: String

    init(_ notes: String, fallback: MediaKind) {
        let lines = notes.components(separatedBy: "\n")
        guard let head = MediaHead(notes: notes) else {
            kind = fallback
            creator = ""
            year = nil
            links = []
            rest = notes
            return
        }
        kind = MediaKind(rawValue: head.kind) ?? fallback
        creator = head.creator ?? ""
        year = head.year
        var i = 1
        var found: [WebLink] = []
        while i < lines.count, let m = lines[i].trimmingCharacters(in: .whitespaces).wholeMatch(of: #/(?:([\w ]+): )?(https?://\S+)/#) {
            let url = String(m.output.2)
            found.append(WebLink(label: m.output.1.map(String.init) ?? WebLink.siteName(url), url: url))
            i += 1
        }
        links = found
        rest = lines[i...].joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var joined: String {
        let creatorPart = creator.trimmingCharacters(in: .whitespaces)
        let head = [kind.label, creatorPart.isEmpty ? nil : creatorPart, year.map(String.init)].compactMap { $0 }.joined(separator: " · ")
        let top = ([head] + links.map { "\($0.label): \($0.url)" }).joined(separator: "\n")
        return rest.isEmpty ? top : "\(top)\n\n\(rest)"
    }
}

extension Store {
    /// What a list holds, by its name: Books, Movies, Shows or Music.
    func mediaKind(_ categoryId: String?) -> MediaKind? {
        MediaKind(categories.first { $0.id == categoryId })
    }

    /// Matches for a typed title, best first.
    func searchMedia(_ title: String, kind: MediaKind, creator: String) async throws -> [MediaMatch] {
        struct R: Decodable { var results: [MediaMatch] }
        var c = URLComponents()
        c.queryItems = [URLQueryItem(name: "q", value: title), URLQueryItem(name: "kind", value: kind.rawValue), URLQueryItem(name: "creator", value: creator)]
        return try await API.get(R.self, "/api/media/search?\(c.percentEncodedQuery ?? "")").results
    }

    /// Adds the match you picked (the server adds its Wikipedia, IMDb and Spotify pages).
    @discardableResult
    func addMedia(_ m: MediaMatch, categoryId: String?) async -> Reminder? {
        do {
            let r = try await API.get(Reminder.self, "/api/reminders", method: "POST",
                                      body: ["text": "", "title": m.title, "categoryId": (categoryId as Any?) ?? NSNull(), "media": m.json] as [String: Any])
            reminders.append(r)
            return r
        } catch {
            self.error = error.localizedDescription
            return nil
        }
    }

    /// Added as typed, without looking it up.
    @discardableResult
    func addMediaAsTyped(_ title: String, creator: String, year: Int? = nil, categoryId: String?) async -> Reminder? {
        var body: [String: Any] = ["text": title, "categoryId": (categoryId as Any?) ?? NSNull(), "exact": true]
        if !creator.isEmpty { body["creator"] = creator }
        if let year { body["year"] = year }
        do {
            let r = try await API.get(Reminder.self, "/api/reminders", method: "POST", body: body)
            reminders.append(r)
            return r
        } catch {
            self.error = error.localizedDescription
            return nil
        }
    }

    /// Covers or posters to choose from: other editions, Apple's artwork, Wikipedia.
    func findCovers(_ title: String, kind: MediaKind, creator: String) async throws -> [CoverChoice] {
        struct R: Decodable { var covers: [CoverChoice] }
        var c = URLComponents()
        c.queryItems = [URLQueryItem(name: "q", value: title), URLQueryItem(name: "kind", value: kind.rawValue), URLQueryItem(name: "creator", value: creator)]
        return try await API.get(R.self, "/api/media/covers?\(c.percentEncodedQuery ?? "")").covers
    }

    /// The match you picked for a reminder that has one already: its full links and the notes they make.
    func completeMedia(_ m: MediaMatch) async throws -> (MediaMatch, String) {
        struct R: Decodable { var media: MediaMatch; var notes: String }
        let r = try await API.get(R.self, "/api/media/complete", method: "POST", body: ["media": m.json])
        return (r.media, r.notes)
    }

    private struct ShareResult: Decodable {
        var reminder: Reminder
        var place: String
        var detail: String?
        var links: [WebLink]
        enum CodingKeys: String, CodingKey { case reminder, place = "where", detail, links }
    }

    /// A pasted web link: the server reads the page and files it (book, movie, album, product, website).
    func addLink(_ url: String, categoryId: String?) async {
        toast = "Reading the page…"
        do {
            let res = try await API.get(ShareResult.self, "/api/reminders/share", method: "POST",
                                        body: ["url": url, "text": "", "categoryId": (categoryId as Any?) ?? NSNull()] as [String: Any])
            reminders.append(res.reminder)
            toastLinks = Array(res.links.prefix(4))
            toast = "Added “\(res.reminder.title)” to \(res.place)" + (res.detail.map { " · \($0)" } ?? "")
        } catch {
            toast = nil
            self.error = error.localizedDescription
        }
    }
}

/// Is this text just a web address?
func isLink(_ text: String) -> Bool {
    text.trimmingCharacters(in: .whitespacesAndNewlines).wholeMatch(of: #/https?://\S+/#.ignoresCase()) != nil
}

/// The cover, poster or album art, or its place kept with an icon, so every row lines up.
struct CoverSlot: View {
    let url: String?
    let kind: MediaKind
    var large = false

    private var size: CGSize {
        if large { return kind == .music ? CGSize(width: 120, height: 120) : CGSize(width: 96, height: 144) }
        return kind == .music ? CGSize(width: 56, height: 56) : CGSize(width: 40, height: 60)
    }

    var body: some View {
        Group {
            if let url, let u = URL(string: url) {
                AsyncImage(url: u) { phase in
                    if let img = phase.image { img.resizable().scaledToFill() } else { placeholder }
                }
            } else {
                placeholder
            }
        }
        .frame(width: size.width, height: size.height)
        .clipShape(RoundedRectangle(cornerRadius: large ? 8 : 5, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: large ? 8 : 5, style: .continuous).strokeBorder(.black.opacity(0.08)))
    }

    private var placeholder: some View {
        ZStack {
            Color.secondary.opacity(0.1)
            Image(systemName: kind.symbol).font(large ? .title : .subheadline).foregroundStyle(.tertiary)
        }
    }
}

/// A book, movie, show or album on its row: always the same three lines
/// (title; author or year; About and its pages) beside its cover.
struct MediaRowBody: View {
    let reminder: Reminder
    let kind: MediaKind
    var category: String?
    let onAbout: () -> Void
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL

    var body: some View {
        let r = reminder
        let head = MediaHead(notes: r.notes)
        // A movie not out yet: the day it comes out.
        let coming = !r.isDone ? r.dueText.map { kind == .movie ? "Out \($0)" : $0 } : nil
        let line = [head?.rowLine, coming, category].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
        let links = WebLink.forRow(url: r.url, notes: r.notes, kind: nil)
        HStack(alignment: .center, spacing: 12) {
            Button(action: onAbout) { CoverSlot(url: r.cover, kind: kind) }
                .buttonStyle(.borderless)
                .accessibilityLabel("About \(r.title)")
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    if r.focused && !r.isDone { Image(systemName: "star.fill").foregroundStyle(Theme.amber).font(.caption.weight(.bold)) }
                    Text(r.title)
                        .font(.system(.body, design: .rounded, weight: .medium))
                        .strikethrough(r.isDone)
                        .foregroundStyle(r.isDone ? .secondary : .primary)
                        .lineLimit(1)
                }
                Text(line.isEmpty ? (kind == .book ? "Author unknown" : " ") : line)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                // As many link chips as fit, never squeezed.
                ViewThatFits(in: .horizontal) {
                    chips(links, 3)
                    chips(links, 2)
                    chips(links, 1)
                    chips(links, 0)
                }
            }
            Spacer(minLength: 0)
        }
        .frame(minHeight: 64)
    }

    private func chips(_ links: [WebLink], _ n: Int) -> some View {
        HStack(spacing: 6) {
            Button(action: onAbout) {
                Text("About")
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 10).padding(.vertical, 4)
                    .foregroundStyle(.white)
                    .background(Theme.tide, in: Capsule())
            }
            .buttonStyle(.borderless)
            ForEach(links.prefix(n)) { l in
                if let u = URL(string: l.url) {
                    Button { openURL(u) } label: {
                        Text(l.label)
                            .font(.caption.weight(.semibold))
                            .lineLimit(1)
                            .padding(.horizontal, 10).padding(.vertical, 4)
                            .foregroundStyle(Theme.tide)
                            .background(Theme.tide.opacity(0.12), in: Capsule())
                    }
                    .buttonStyle(.borderless)
                }
            }
        }
        .fixedSize()
    }
}

/// Title and author (director, artist) boxes, Find, and the matches with
/// their covers, to confirm the right one.
struct MediaSearchFields: View {
    let kind: MediaKind
    @Binding var title: String
    @Binding var creator: String
    @Binding var year: String
    @Binding var picked: MediaMatch?
    @Binding var searched: Bool
    @Environment(Store.self) private var store
    @State private var results: [MediaMatch] = []
    @State private var busy = false
    @State private var failure: String?
    @FocusState private var typing: Bool

    var body: some View {
        Section {
            TextField(kind == .music ? "Album or band" : "Title", text: $title)
                .font(.system(.title3, design: .rounded))
                .focused($typing)
                .submitLabel(.search)
                .onSubmit { Task { await find() } }
                .onChange(of: title) { _, _ in picked = nil }
            HStack {
                TextField("\(kind.creatorLabel) (optional)", text: $creator)
                    .textInputAutocapitalization(.words)
                    .submitLabel(.search)
                    .onSubmit { Task { await find() } }
                TextField("Year", text: Binding(get: { year }, set: { year = String($0.filter(\.isNumber).prefix(4)) }))
                    .keyboardType(.numberPad)
                    .frame(width: 56)
                Button {
                    Task { await find() }
                } label: {
                    if busy { ProgressView() } else { Text("Find").bold() }
                }
                .buttonStyle(.borderedProminent)
                .tint(Theme.tide)
                .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || busy)
            }
        } footer: {
            Text("Find shows the matches with their covers; tap the right one.")
        }
        .onAppear { if title.isEmpty { typing = true } }

        if let failure {
            Section { Text(failure).foregroundStyle(.secondary) }
        } else if searched && results.isEmpty && !busy {
            Section { Text("No matches. Check the spelling, or add it as typed.").foregroundStyle(.secondary) }
        }
        if !results.isEmpty {
            Section("Matches") {
                ForEach(results) { m in
                    Button {
                        picked = picked == m ? nil : m
                    } label: {
                        HStack(spacing: 12) {
                            CoverSlot(url: m.cover, kind: m.mediaKind)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(m.title).font(.body.weight(.semibold)).foregroundStyle(.primary).lineLimit(2)
                                Text(m.details).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                                Text(m.links.map(\.label).joined(separator: " · ")).font(.caption).foregroundStyle(.tertiary).lineLimit(1)
                            }
                            Spacer(minLength: 0)
                            Image(systemName: picked == m ? "checkmark.circle.fill" : "circle")
                                .font(.title3)
                                .foregroundStyle(picked == m ? Theme.tide : Color.secondary.opacity(0.5))
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func find() async {
        let t = title.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty, !busy else { return }
        typing = false
        busy = true
        failure = nil
        defer { busy = false }
        do {
            var found = try await store.searchMedia(t, kind: kind, creator: creator.trimmingCharacters(in: .whitespaces))
            // A typed year: those from that year first.
            if let y = Int(year), year.count == 4 {
                found = found.filter { $0.year == y } + found.filter { $0.year != y }
            }
            results = found
            picked = results.first
        } catch {
            results = []
            failure = error.localizedDescription
        }
        searched = true
    }
}

/// Adding to Books, Movies, Shows or Music: search the title, see the
/// covers, pick the right one. (Or add it as typed.)
struct MediaAddForm: View {
    let kind: MediaKind
    @Binding var categoryId: String?
    let familyOf: String?
    @Binding var title: String
    @Binding var creator: String
    @Binding var year: String
    @Binding var picked: MediaMatch?
    @Binding var searched: Bool
    let onPhoto: (PhotosPickerItem) -> Void
    @State private var photo: PhotosPickerItem?

    var body: some View {
        Section {
            HStack {
                CategoryMenu(categoryId: $categoryId, familyOf: familyOf)
                Spacer()
                PhotosPicker(selection: $photo, matching: .images) {
                    Label("From a photo", systemImage: "photo.badge.plus").font(.subheadline)
                }
                .buttonStyle(.borderless)
            }
            .onChange(of: photo) { _, item in
                guard let item else { return }
                photo = nil
                onPhoto(item)
            }
        }
        MediaSearchFields(kind: kind, title: $title, creator: $creator, year: $year, picked: $picked, searched: $searched)
    }
}

/// "Find the right match" from a book's details: search again and pick.
struct MediaMatchSheet: View {
    let kind: MediaKind
    let startTitle: String
    let startCreator: String
    let onPick: (MediaMatch) async -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var creator = ""
    @State private var year = ""
    @State private var picked: MediaMatch?
    @State private var searched = false
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Form {
                MediaSearchFields(kind: kind, title: $title, creator: $creator, year: $year, picked: $picked, searched: $searched)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.page.ignoresSafeArea())
            .navigationTitle("Find the right match")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "Saving…" : "Use this") {
                        guard let p = picked else { return }
                        saving = true
                        Task {
                            await onPick(p)
                            dismiss()
                        }
                    }
                    .bold()
                    .disabled(picked == nil || saving)
                }
            }
            .onAppear {
                title = startTitle
                creator = startCreator
            }
        }
    }
}

/// A book/movie/show/album's details in the editor: the cover, title and
/// author in their own boxes, its links once, and "Find the right match".
struct MediaEditSection: View {
    @Binding var r: Reminder
    let kind: MediaKind
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var matching = false
    @State private var showingAbout = false
    @State private var choosingCover = false

    var body: some View {
        let parts = MediaNotes(r.notes, fallback: kind)
        Section {
            HStack(alignment: .top, spacing: 14) {
                VStack(spacing: 6) {
                    Button { choosingCover = true } label: { CoverSlot(url: r.cover, kind: parts.kind, large: true) }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("Choose a cover")
                    Button(r.cover == nil ? "Choose" : "Change") { choosingCover = true }
                        .font(.caption.weight(.semibold))
                        .buttonStyle(.borderless)
                }
                VStack(alignment: .leading, spacing: 10) {
                    TextField(parts.kind == .music ? "Album or band" : "Title", text: $r.title, axis: .vertical)
                        .font(.headline)
                    TextField(parts.kind.creatorLabel, text: Binding(
                        get: { MediaNotes(r.notes, fallback: kind).creator },
                        set: { v in
                            var p = MediaNotes(r.notes, fallback: kind)
                            p.creator = v
                            r.notes = p.joined
                        }
                    ))
                    .textInputAutocapitalization(.words)
                    .foregroundStyle(.secondary)
                    TextField("Year", text: Binding(
                        get: { MediaNotes(r.notes, fallback: kind).year.map(String.init) ?? "" },
                        set: { v in
                            let digits = String(v.filter(\.isNumber).prefix(4))
                            var p = MediaNotes(r.notes, fallback: kind)
                            p.year = digits.isEmpty ? nil : Int(digits)
                            r.notes = p.joined
                        }
                    ))
                    .keyboardType(.numberPad)
                    .foregroundStyle(.secondary)
                    Button { matching = true } label: {
                        Label("Find the right match", systemImage: "magnifyingglass").font(.subheadline.weight(.semibold))
                    }
                    .buttonStyle(.bordered)
                    .tint(Theme.tide)
                    Button { showingAbout = true } label: {
                        Label("About", systemImage: "info.circle").font(.subheadline.weight(.semibold))
                    }
                    .buttonStyle(.borderless)
                }
            }
            .padding(.vertical, 4)
        }
        .sheet(isPresented: $matching) {
            MediaMatchSheet(kind: parts.kind, startTitle: r.title, startCreator: parts.creator) { m in
                await apply(m)
            }
        }
        .sheet(isPresented: $showingAbout) { AboutView(reminder: r) }
        .sheet(isPresented: $choosingCover) {
            CoverPicker(kind: parts.kind, title: r.title, creator: parts.creator, current: r.cover) { r.cover = $0 }
        }
        Section("Notes") {
            TextField("Notes", text: Binding(
                get: { MediaNotes(r.notes, fallback: kind).rest },
                set: { v in
                    var p = MediaNotes(r.notes, fallback: kind)
                    p.rest = v
                    r.notes = MediaHead(notes: r.notes) == nil && p.creator.isEmpty && p.links.isEmpty ? v : p.joined
                }
            ), axis: .vertical)
            .lineLimit(3...10)
        }
        let links = WebLink.forRow(url: r.url, notes: r.notes, kind: nil)
        if !links.isEmpty {
            Section("Links") {
                ForEach(links) { l in
                    if let u = URL(string: l.url) {
                        Button { openURL(u) } label: { Label(l.label, systemImage: "arrow.up.right.square") }
                    }
                }
            }
        }
    }

    /// A release day still to come, at the all-day reminder time.
    static func upcoming(_ release: String?, allDayTime: String) -> Date? {
        guard let release, let d = DateFormatter.day.date(from: release) else { return nil }
        let (h, m) = Alerts.parseHHMM(allDayTime) ?? (9, 0)
        guard let at = Calendar.current.date(bySettingHour: h, minute: m, second: 0, of: d),
              Calendar.current.startOfDay(for: d) > Calendar.current.startOfDay(for: Date()) else { return nil }
        return at
    }

    /// The picked match replaces the details and links; your own notes stay.
    private func apply(_ m: MediaMatch) async {
        let rest = MediaNotes(r.notes, fallback: kind).rest
        do {
            let (done, notes) = try await store.completeMedia(m)
            r.title = done.title
            r.notes = rest.isEmpty ? notes : "\(notes)\n\n\(rest)"
            r.cover = done.cover ?? r.cover
            if let first = done.links.first { r.url = first.url }
            // Not out yet: an all-day reminder on the day it comes out (unless it has a date).
            if r.dueAt == nil, let day = Self.upcoming(done.release, allDayTime: store.me?.allDayTime ?? "09:00") {
                r.dueAt = day
                r.allDay = true
            }
        } catch {
            store.error = error.localizedDescription
        }
    }
}

struct CoverChoice: Decodable, Hashable, Identifiable {
    var url: String
    var source: String
    var id: String { url }
}

/// Choosing your own cover or poster: search, tap one, or paste a picture's link.
struct CoverPicker: View {
    let kind: MediaKind
    let title: String
    let creator: String
    let current: String?
    let onPick: (String?) -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var covers: [CoverChoice] = []
    @State private var busy = false
    @State private var failure: String?
    @State private var link = ""

    private var noun: String { kind == .book ? "cover" : kind == .music ? "album art" : "poster" }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        TextField("Search", text: $query)
                            .textFieldStyle(.roundedBorder)
                            .submitLabel(.search)
                            .onSubmit { Task { await find() } }
                        Button { Task { await find() } } label: { if busy { ProgressView() } else { Text("Find").bold() } }
                            .buttonStyle(.borderedProminent).tint(Theme.tide)
                            .disabled(query.trimmingCharacters(in: .whitespaces).isEmpty || busy)
                    }
                    if let failure { Text(failure).font(.subheadline).foregroundStyle(.secondary) }
                    else if !busy && covers.isEmpty { Text("No \(noun)s found. Try another search, or paste a link below.").font(.subheadline).foregroundStyle(.secondary) }
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: kind == .music ? 96 : 84), spacing: 10)], spacing: 12) {
                        ForEach(covers) { c in
                            Button {
                                onPick(c.url)
                                dismiss()
                            } label: {
                                VStack(spacing: 3) {
                                    AsyncImage(url: URL(string: c.url)) { phase in
                                        if let img = phase.image { img.resizable().scaledToFill() } else { Color.secondary.opacity(0.12) }
                                    }
                                    .frame(width: kind == .music ? 96 : 84, height: kind == .music ? 96 : 126)
                                    .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                                    .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous)
                                        .strokeBorder(c.url == current ? Theme.tide : .black.opacity(0.08), lineWidth: c.url == current ? 3 : 1))
                                    Text(c.source).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Or paste a picture's link").font(.subheadline.weight(.semibold))
                        HStack {
                            TextField("https://…", text: $link)
                                .textFieldStyle(.roundedBorder)
                                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                            Button("Use") {
                                onPick(link.trimmingCharacters(in: .whitespaces))
                                dismiss()
                            }
                            .disabled(!link.trimmingCharacters(in: .whitespaces).lowercased().hasPrefix("https://"))
                        }
                    }
                    if current != nil {
                        Button("Remove \(noun)", role: .destructive) {
                            onPick(nil)
                            dismiss()
                        }
                    }
                }
                .padding()
            }
            .background(Theme.page.ignoresSafeArea())
            .navigationTitle("Choose a \(noun)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .task {
                query = title
                await find()
            }
        }
    }

    private func find() async {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty, !busy else { return }
        busy = true
        failure = nil
        defer { busy = false }
        do { covers = try await store.findCovers(q, kind: kind, creator: q == title ? creator : "") }
        catch { covers = []; failure = error.localizedDescription }
    }
}
