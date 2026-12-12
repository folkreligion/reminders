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
                                Text([h.kind == "book" ? "Book" : h.kind == "movie" ? "Movie" : "TV show", h.creator, h.year.map(String.init)]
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
                    }
                    if let links = info?.links, !links.isEmpty {
                        FlowLinks(links: links)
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
