import Foundation
import MapKit

/// Places to Go: finding a place on the map, and directions to it.
enum Spots {
    /// Kinds of food to pick from (the same list as the website).
    static let cuisines = [
        "American", "Bakery", "Barbecue", "Breakfast", "Burgers", "Cafe", "Chinese", "Dessert", "Ethiopian", "French", "Greek",
        "Indian", "Italian", "Japanese", "Korean", "Mediterranean", "Mexican", "Middle Eastern", "Pizza", "Ramen", "Sandwiches",
        "Seafood", "Spanish", "Steakhouse", "Sushi", "Tacos", "Thai", "Vegan", "Vegetarian", "Vietnamese",
    ]

    struct Found { var spot: Spot; var website: String? }

    /// Apple Maps search for a place by name, near the places already saved.
    static func search(_ q: String, near: CLLocationCoordinate2D?) async -> [Found] {
        let req = MKLocalSearch.Request()
        req.naturalLanguageQuery = q
        req.resultTypes = [.pointOfInterest, .address]
        if let near { req.region = MKCoordinateRegion(center: near, latitudinalMeters: 80_000, longitudinalMeters: 80_000) }
        guard let items = try? await MKLocalSearch(request: req).start().mapItems else { return [] }
        return items.prefix(6).map(found)
    }

    /// A search suggestion turned into a place.
    static func resolve(_ completion: MKLocalSearchCompletion) async -> Found? {
        guard let item = try? await MKLocalSearch(request: MKLocalSearch.Request(completion: completion)).start().mapItems.first else { return nil }
        var f = found(item)
        if f.spot.address == nil, !completion.subtitle.isEmpty { f.spot.address = completion.subtitle }
        return f
    }

    private static func found(_ item: MKMapItem) -> Found {
        let c = item.location.coordinate
        return Found(
            spot: Spot(name: item.name ?? "Place", address: item.address?.shortAddress, lat: c.latitude, lng: c.longitude),
            website: item.url?.absoluteString
        )
    }

    /// Middle of the saved places.
    static func center(_ items: [Reminder]) -> CLLocationCoordinate2D? {
        let s = items.compactMap(\.spot)
        guard !s.isEmpty else { return nil }
        return CLLocationCoordinate2D(latitude: s.map(\.lat).reduce(0, +) / Double(s.count),
                                      longitude: s.map(\.lng).reduce(0, +) / Double(s.count))
    }

    /// Google Maps directions (opens the Google Maps app when it's installed).
    static func directions(_ r: Reminder) -> URL? {
        var c = URLComponents(string: "https://www.google.com/maps/dir/")!
        let dest = r.spot.map { "\($0.lat),\($0.lng)" } ?? r.title
        c.queryItems = [URLQueryItem(name: "api", value: "1"), URLQueryItem(name: "destination", value: dest)]
        return c.url
    }
}
