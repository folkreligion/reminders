import SwiftUI

/// What a book, movie or show is about: its cover, a summary and its pages.
struct AboutView: View {
    let reminder: Reminder
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var info: AboutInfo?
    @State private var failed = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    HStack(alignment: .top, spacing: 16) {
                        if let c = reminder.cover ?? info?.cover, let u = URL(string: c) {
                            AsyncImage(url: u) { img in img.resizable().scaledToFill() } placeholder: { Color.secondary.opacity(0.15) }
                                .frame(width: 96, height: 144)
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .shadow(radius: 2)
                        }
                        VStack(alignment: .leading, spacing: 6) {
                            Text(reminder.title).font(.system(.title3, design: .rounded, weight: .bold))
                            if let h = MediaHead(notes: reminder.notes) {
                                Text([MediaKind(rawValue: h.kind)?.label ?? "Book", h.creator, h.year.map(String.init)]
                                    .compactMap { $0 }.joined(separator: " · "))
                                    .font(.subheadline).foregroundStyle(.secondary)
                            }
                        }
                    }
                    if info == nil && !failed {
                        ProgressView("Looking it up…").frame(maxWidth: .infinity)
                    } else if let s = info?.summary, !s.isEmpty {
                        Text(s).font(.body)
                        if let src = info?.source { Text("From \(src.label)").font(.caption).foregroundStyle(.secondary) }
                    } else {
                        Text("Couldn't find a description for this one.").foregroundStyle(.secondary)
                        // Look it up yourself: the title and author on Google.
                        if let u = URL(string: info?.search ?? googleSearch) {
                            Link(destination: u) {
                                Label("Search Google for it", systemImage: "magnifyingglass")
                                    .font(.subheadline.weight(.semibold))
                                    .padding(.horizontal, 14).padding(.vertical, 9)
                                    .foregroundStyle(.white)
                                    .background(Theme.tide, in: Capsule())
                            }
                        }
                    }
                    if let links = info?.links, !links.isEmpty || !(info?.summary ?? "").isEmpty {
                        let google = (info?.summary ?? "").isEmpty ? [] : (info?.search).map { [WebLink(label: "Google", url: $0)] } ?? []
                        FlowLinks(links: links + google)
                    }
                }
                .padding()
            }
            .navigationTitle("About")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .task {
            do {
                let got = try await API.get(AboutInfo.self, "/api/reminders/\(reminder.id)/about")
                info = got
                // The server saves the cover it found; show it in the list too.
                if reminder.cover == nil, got.cover != nil { await store.load() }
            } catch {
                failed = true
            }
        }
    }
}

extension AboutView {
    /// Google search for its title and author, when the server didn't answer.
    var googleSearch: String {
        let h = MediaHead(notes: reminder.notes)
        let q = ["\"\(reminder.title)\"", h?.creator, h?.kind == "music" ? "album" : h?.kind == "book" || h == nil ? "book" : h?.kind]
            .compactMap { $0 }.joined(separator: " ")
        return "https://www.google.com/search?q=" + (q.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")
    }
}

private struct FlowLinks: View {
    let links: [WebLink]
    @Environment(\.openURL) private var openURL

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(links) { l in
                    if let u = URL(string: l.url) {
                        Button { openURL(u) } label: {
                            Label(l.label, systemImage: "arrow.up.right.square")
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 12).padding(.vertical, 7)
                                .background(Theme.tide.opacity(0.12), in: Capsule())
                        }
                        .foregroundStyle(Theme.tide)
                    }
                }
            }
        }
    }
}
