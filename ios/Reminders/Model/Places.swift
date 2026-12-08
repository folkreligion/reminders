import CoreLocation
import Foundation
import MapKit
import Observation

/// Location permission and finding places for location reminders.
@MainActor
@Observable
final class Places: NSObject, CLLocationManagerDelegate {
    static let shared = Places()
    /// iOS watches at most 20 areas per app.
    nonisolated static let limit = 20

    private let manager = CLLocationManager()
    private(set) var status: CLAuthorizationStatus
    private var waiting: [CheckedContinuation<Void, Never>] = []

    override init() {
        status = manager.authorizationStatus
        super.init()
        manager.delegate = self
    }

    /// "While using the app" is enough: iOS itself watches the places, even when the app is closed.
    nonisolated static var canWatch: Bool {
        let s = CLLocationManager().authorizationStatus
        return s == .authorizedWhenInUse || s == .authorizedAlways
    }

    var allowed: Bool { status == .authorizedWhenInUse || status == .authorizedAlways }
    var denied: Bool { status == .denied || status == .restricted }

    func requestPermission() async -> Bool {
        if status == .notDetermined {
            await withCheckedContinuation { c in
                waiting.append(c)
                manager.requestWhenInUseAuthorization()
            }
        }
        return allowed
    }

    nonisolated func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        let s = m.authorizationStatus
        Task { @MainActor in
            self.status = s
            if s != .notDetermined {
                let w = self.waiting
                self.waiting = []
                w.forEach { $0.resume() }
            }
        }
    }

    /// Where the phone is now, named after the nearest address if possible.
    func here() async -> Place? {
        guard await requestPermission() else { return nil }
        var found: CLLocation?
        do {
            for try await update in CLLocationUpdate.liveUpdates() {
                if let loc = update.location, loc.horizontalAccuracy < 200 { found = loc; break }
            }
        } catch { return nil }
        guard let loc = found else { return nil }
        var name = "Current location"
        var address: String?
        if let req = MKReverseGeocodingRequest(location: loc), let item = try? await req.mapItems.first {
            name = item.name ?? name
            address = item.address?.shortAddress
        }
        return Place(name: name, address: address, lat: loc.coordinate.latitude, lng: loc.coordinate.longitude, radius: 150, on: "arrive")
    }

    /// Turns a search suggestion into a place.
    func place(for completion: MKLocalSearchCompletion) async -> Place? {
        let search = MKLocalSearch(request: MKLocalSearch.Request(completion: completion))
        guard let item = try? await search.start().mapItems.first else { return nil }
        let c = item.location.coordinate
        return Place(name: item.name ?? completion.title, address: completion.subtitle.isEmpty ? nil : completion.subtitle,
                     lat: c.latitude, lng: c.longitude, radius: 150, on: "arrive")
    }
}

/// Live search suggestions as you type ("Target", "123 Main St").
@MainActor
@Observable
final class PlaceSearch: NSObject, MKLocalSearchCompleterDelegate {
    private let completer = MKLocalSearchCompleter()
    var results: [MKLocalSearchCompletion] = []
    var query = "" {
        didSet { completer.queryFragment = query }
    }

    override init() {
        super.init()
        completer.delegate = self
        completer.resultTypes = [.pointOfInterest, .address]
    }

    nonisolated func completerDidUpdateResults(_ c: MKLocalSearchCompleter) {
        let r = c.results
        Task { @MainActor in self.results = r }
    }

    nonisolated func completer(_ c: MKLocalSearchCompleter, didFailWithError error: Error) {}
}
