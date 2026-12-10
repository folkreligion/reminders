import SwiftUI

/// A month on the home page. Dots show days with reminders; tap a day to see them.
struct CalendarCard: View {
    var onPick: (Date) -> Void
    @Environment(Store.self) private var store
    @State private var month = Calendar.current.date(from: Calendar.current.dateComponents([.year, .month], from: Date()))!

    private let cal = Calendar.current

    var body: some View {
        let days = gridDays()
        let marks = dayMarks()
        VStack(spacing: 10) {
            HStack {
                Text(month.formatted(.dateTime.month(.wide).year()))
                    .font(.system(.headline, design: .rounded))
                Spacer()
                Button { shift(-1) } label: { Image(systemName: "chevron.left") }
                    .accessibilityLabel("Previous month")
                Button { month = cal.date(from: cal.dateComponents([.year, .month], from: Date()))! } label: {
                    Text("Today").font(.subheadline.weight(.semibold))
                }
                .padding(.horizontal, 6)
                Button { shift(1) } label: { Image(systemName: "chevron.right") }
                    .accessibilityLabel("Next month")
            }
            .buttonStyle(.borderless)

            HStack(spacing: 0) {
                ForEach(weekdaySymbols(), id: \.self) { d in
                    Text(d).font(.caption2.weight(.semibold)).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                }
            }

            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 4) {
                ForEach(days.indices, id: \.self) { i in
                    if let day = days[i] {
                        let key = cal.startOfDay(for: day)
                        let colors = marks[key] ?? []
                        let isToday = cal.isDateInToday(day)
                        Button { onPick(day) } label: {
                            VStack(spacing: 3) {
                                Text("\(cal.component(.day, from: day))")
                                    .font(.system(.subheadline, design: .rounded, weight: isToday ? .bold : .regular))
                                    .foregroundStyle(isToday ? .white : (day < cal.startOfDay(for: Date()) ? .secondary : .primary))
                                    .frame(width: 30, height: 30)
                                    .background(isToday ? Theme.tide : .clear, in: Circle())
                                HStack(spacing: 2) {
                                    ForEach(Array(colors.prefix(3).enumerated()), id: \.offset) { _, c in
                                        Circle().fill(c).frame(width: 5, height: 5)
                                    }
                                }
                                .frame(height: 5)
                            }
                            .frame(maxWidth: .infinity)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(day.formatted(date: .complete, time: .omitted)), \(colors.count) reminders")
                    } else {
                        Color.clear.frame(height: 38)
                    }
                }
            }
        }
        .card()
        .gesture(DragGesture(minimumDistance: 30).onEnded { v in
            if v.translation.width < -40 { shift(1) } else if v.translation.width > 40 { shift(-1) }
        })
    }

    private func shift(_ n: Int) {
        withAnimation(.snappy) { month = cal.date(byAdding: .month, value: n, to: month)! }
    }

    private func weekdaySymbols() -> [String] {
        let s = cal.veryShortWeekdaySymbols
        let first = cal.firstWeekday - 1
        return Array(s[first...] + s[..<first]).enumerated().map { "\($0.element)\(String(repeating: "\u{200B}", count: $0.offset))" }
    }

    /// The month's days, padded with blanks so the 1st falls on its weekday.
    private func gridDays() -> [Date?] {
        let range = cal.range(of: .day, in: .month, for: month)!
        let weekday = cal.component(.weekday, from: month)
        let lead = (weekday - cal.firstWeekday + 7) % 7
        var out: [Date?] = Array(repeating: nil, count: lead)
        for d in range { out.append(cal.date(byAdding: .day, value: d - 1, to: month)) }
        while out.count % 7 != 0 { out.append(nil) }
        return out
    }

    /// Category colors of open reminders on each day of this month.
    private func dayMarks() -> [Date: [Color]] {
        var out: [Date: [Color]] = [:]
        let end = cal.date(byAdding: .month, value: 1, to: month)!
        for r in store.reminders where !r.isDone {
            guard let d = r.dueAt, d >= month, d < end else { continue }
            let c = store.categories.first { $0.id == r.categoryId }
            out[cal.startOfDay(for: d), default: []].append(c.map { Color(hex: $0.color) } ?? .secondary)
        }
        return out
    }
}
