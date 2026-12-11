import Foundation

/// Groceries sorted into store aisles ("2 lbs chicken breast" → Meat & Seafood).
/// Same word lists as the website (scripts/aisles.py writes both).
enum Aisles {
    struct Aisle: Hashable, Identifiable { var key: String; var name: String; var icon: String; var id: String { key } }

    static let other = Aisle(key: "other", name: "Other", icon: "🛒")
    static let all: [Aisle] = data.map { Aisle(key: $0.key, name: $0.name, icon: $0.icon) } + [other]

    private static let matchers: [(key: String, len: Int, re: NSRegularExpression)] = data.flatMap { a in
        a.terms.compactMap { t in
            (try? NSRegularExpression(pattern: "(?:^|[^a-z])(\(NSRegularExpression.escapedPattern(for: t))(?:e?s)?)(?![a-z])")).map { (key: a.key, len: t.count, re: $0) }
        }
    }

    private static let qty = try! NSRegularExpression(
        pattern: "\\b\\d+(\\.\\d+)?\\s*(x|lbs?|pounds?|oz|ounces?|kg|g|grams?|gal(lons?)?|l|liters?|ml|dozen|doz|packs?|bags?|boxes?|cans?|jars?|bottles?|cartons?)?\\b"
    )

    static func of(_ title: String) -> Aisle {
        var t = title.lowercased().replacingOccurrences(of: "’", with: "").replacingOccurrences(of: "'", with: "")
        t = qty.stringByReplacingMatches(in: t, range: NSRange(t.startIndex..., in: t), withTemplate: " ")
        if t.range(of: "\\bfrozen\\b", options: .regularExpression) != nil { return all.first { $0.key == "frozen" } ?? other }
        let range = NSRange(t.startIndex..., in: t)
        var best: (key: String, end: Int, len: Int)?
        for m in matchers {
            guard let hit = m.re.firstMatch(in: t, range: range) else { continue }
            let end = hit.range.location + hit.range.length
            if best == nil || end > best!.end || (end == best!.end && m.len > best!.len) { best = (m.key, end, m.len) }
        }
        guard let b = best else { return other }
        return all.first { $0.key == b.key } ?? other
    }
}

extension Aisles {
    /// Ingredient lines from a recipe's notes: bullets and numbering dropped,
    /// links and headings ("Ingredients:") skipped. Same rules as the website.
    static func ingredientLines(_ notes: String) -> [String] {
        var out: [String] = []
        for raw in notes.components(separatedBy: "\n") {
            var l = raw.replacingOccurrences(of: #"^\s*(?:[-*•·▢□☐]|\d+[.)])\s+"#, with: "", options: .regularExpression)
            l = l.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
            if l.isEmpty || l.count > 80 { continue }
            if l.range(of: "https?://", options: [.regularExpression, .caseInsensitive]) != nil { continue }
            if l.hasSuffix(":") || l.range(of: #"^(ingredients|directions|instructions|method|steps|notes?)\b"#, options: [.regularExpression, .caseInsensitive]) != nil { continue }
            if !out.contains(l) { out.append(l) }
        }
        return out
    }
}
