import SwiftUI
import UIKit

/// Anchor's look: deep-sea navy, tide teal, warm sand.
enum Theme {
    static let navy = Color(hex: "#0b2545")
    static let tide = Color.accentColor
    static let coral = Color(hex: "#e4572e")
    static let amber = Color(hex: "#f2a541")
    static let kelp = Color(hex: "#2a9d5c")

    /// Page background: sand by day, deep water by night.
    static let page = Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.04, green: 0.08, blue: 0.13, alpha: 1) : UIColor(red: 0.965, green: 0.945, blue: 0.906, alpha: 1) })
    /// Cards and rows on top of it.
    static let card = Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.08, green: 0.14, blue: 0.21, alpha: 1) : .white })
    static let line = Color.primary.opacity(0.08)

    static let palette = Icons.colors
}

extension View {
    /// A rounded card on the sand background.
    func card(padding: CGFloat = 14) -> some View {
        self.padding(padding)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .shadow(color: .black.opacity(0.05), radius: 6, y: 2)
    }
}

/// Rounded-square check box (not Apple's circle).
struct CheckBox: View {
    var done: Bool
    var tint: Color = Theme.tide
    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 7, style: .continuous)
                .strokeBorder(done ? tint : Color.secondary.opacity(0.5), lineWidth: 2)
                .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(done ? tint : .clear))
            if done { Image(systemName: "checkmark").font(.system(size: 12, weight: .heavy)).foregroundStyle(.white) }
        }
        .frame(width: 24, height: 24)
        .contentShape(Rectangle())
    }
}

/// A category's symbol in its color, or a dot when it has none.
struct CategoryMark: View {
    var category: Category?
    var size: CGFloat = 16
    var body: some View {
        let color = category.map { Color(hex: $0.color) } ?? .secondary
        if let image = Icons.image(category?.icon) {
            Image(image).renderingMode(.template).resizable().scaledToFit()
                .frame(width: size + 2, height: size + 2).foregroundStyle(color).frame(width: size + 8)
        } else if category == nil {
            Image(systemName: "tray.fill").font(.system(size: size, weight: .semibold)).foregroundStyle(.secondary).frame(width: size + 8)
        } else {
            Circle().fill(color).frame(width: size * 0.65, height: size * 0.65).frame(width: size + 8)
        }
    }
}

/// The round "+" in the bottom corner of every screen.
struct AddButton: View {
    var target: AddTarget
    @Environment(Router.self) private var router
    var body: some View {
        Button {
            router.adding = target
        } label: {
            Image(systemName: "plus")
                .font(.system(size: 26, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 60, height: 60)
                .background(Theme.tide, in: Circle())
                .shadow(color: Theme.navy.opacity(0.35), radius: 10, y: 4)
        }
        .accessibilityLabel("New reminder")
        .padding(.trailing, 20)
        .padding(.bottom, 12)
    }
}

extension View {
    /// Adds the floating "+" button; new reminders start out as `target` says (category, day…).
    func addButton(_ target: AddTarget = AddTarget()) -> some View {
        overlay(alignment: .bottomTrailing) { AddButton(target: target) }
    }
}

/// "anchor." in heavy lower-case type, centered at the top of the home page.
struct Wordmark: View {
    var size: CGFloat = 24
    var body: some View {
        Text("anchor\(Text(".").foregroundStyle(Theme.tide))")
            .font(.system(size: size, weight: .black, design: .default))
            .tracking(-0.8)
            .accessibilityLabel("Anchor")
    }
}
