import SwiftUI

/// The morning summary: weather, what's still to do, focus tasks, today's all-day items.
struct SummaryView: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var summary: Summary?
    @State private var failed = false
    @State private var done: Set<String> = []

    private var hello: String {
        let h = Calendar.current.component(.hour, from: Date())
        return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"
    }

    var body: some View {
        NavigationStack {
            List {
                if let s = summary {
                    if let w = s.weather {
                        Section {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("\(w.icon) \(w.temp)°\(w.unit)").font(.system(.largeTitle, design: .rounded, weight: .bold))
                                Text([w.text, "high \(w.high)°", "low \(w.low)°", w.rain.map { "\($0)% rain" }, w.place].compactMap { $0 }.joined(separator: " · "))
                                    .font(.subheadline).foregroundStyle(.secondary)
                            }
                            .padding(.vertical, 4)
                        }
                    } else {
                        Section { Text("Add your city in Settings › Morning summary to see the weather here.").font(.footnote).foregroundStyle(.secondary) }
                    }
                    group("Still to do", s.triggered, .red)
                    group("★ Focus", s.focus, .orange)
                    group("Today", s.allDay, .secondary)
                    group("Later today", s.later, .secondary)
                    if s.triggered.isEmpty && s.focus.isEmpty && s.allDay.isEmpty && s.later.isEmpty {
                        Section { Text("Nothing waiting on you. Enjoy the day!").foregroundStyle(.secondary) }
                    }
                } else if failed {
                    Text("Couldn't load the summary.").foregroundStyle(.red)
                } else {
                    ProgressView()
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.page.ignoresSafeArea())
            .navigationTitle("☀️ \(hello)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.bold() } }
            .task { await load() }
            .refreshable { await load() }
        }
    }

    private func load() async {
        do { summary = try await API.get(Summary.self, "/api/summary") } catch { failed = true }
    }

    @ViewBuilder
    private func group(_ title: String, _ items: [Reminder], _ tone: Color) -> some View {
        let left = items.filter { !done.contains($0.id) }
        if !left.isEmpty {
            Section {
                ForEach(left) { r in
                    HStack(spacing: 12) {
                        Button {
                            done.insert(r.id)
                            Task { await store.complete(r) }
                        } label: { Image(systemName: "circle").font(.title3).foregroundStyle(.secondary) }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("Mark \(r.title) done")
                        VStack(alignment: .leading, spacing: 2) {
                            Text(r.title)
                            if let due = r.dueText { Text(due).font(.caption).foregroundStyle(.secondary) }
                        }
                        Spacer()
                    }
                    .contentShape(Rectangle())
                    .onTapGesture {
                        dismiss()
                        Task {
                            try? await Task.sleep(for: .milliseconds(450))
                            Router.shared.editing = EditTarget(id: r.id)
                        }
                    }
                }
            } header: {
                Text(title).foregroundStyle(tone)
            }
        }
    }
}
