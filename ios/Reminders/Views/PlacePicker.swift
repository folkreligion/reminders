import MapKit
import SwiftUI

/// Search for a place, or use where you are now.
struct PlacePicker: View {
    var onPick: (Place) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var search = PlaceSearch()
    @State private var busy = false
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button {
                        Task { await pick { await Places.shared.here() } }
                    } label: {
                        Label("Current location", systemImage: "location.fill")
                    }
                    if let problem { Text(problem).font(.footnote).foregroundStyle(.red) }
                }
                if !search.results.isEmpty {
                    Section("Results") {
                        ForEach(search.results, id: \.self) { r in
                            Button {
                                Task { await pick { await Places.shared.place(for: r) } }
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(r.title).foregroundStyle(.primary)
                                    if !r.subtitle.isEmpty {
                                        Text(r.subtitle).font(.caption).foregroundStyle(.secondary)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .searchable(text: $search.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Store, address, or place")
            .navigationTitle("Choose a place")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            }
            .overlay { if busy { ProgressView() } }
        }
    }

    private func pick(_ find: () async -> Place?) async {
        busy = true
        defer { busy = false }
        guard await Places.shared.requestPermission() else {
            problem = "Location is off for this app. Turn it on in iPhone Settings → Reminders → Location (While Using)."
            return
        }
        if let p = await find() {
            onPick(p)
            dismiss()
        } else {
            problem = "Couldn't find that place. Try another search."
        }
    }
}

/// Where and when a location reminder goes off, with a small map.
struct PlaceSection: View {
    @Binding var place: Place?
    @State private var choosing = false

    var body: some View {
        Section {
            if let p = place {
                Picker("Remind me", selection: Binding(get: { p.on }, set: { place?.on = $0 })) {
                    Text("When I arrive").tag("arrive")
                    Text("When I leave").tag("leave")
                }
                .pickerStyle(.segmented)
                Button { choosing = true } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(p.name).foregroundStyle(.primary)
                        if let a = p.address { Text(a).font(.caption).foregroundStyle(.secondary) }
                    }
                }
                Map(initialPosition: .region(MKCoordinateRegion(center: p.coordinate, latitudinalMeters: p.radius * 5, longitudinalMeters: p.radius * 5)), interactionModes: []) {
                    MapCircle(center: p.coordinate, radius: p.radius)
                        .foregroundStyle(Color.accentColor.opacity(0.2))
                        .stroke(Color.accentColor, lineWidth: 2)
                    Marker(p.name, coordinate: p.coordinate)
                }
                .frame(height: 160)
                .id("\(p.lat),\(p.lng),\(p.radius)")
                .listRowInsets(EdgeInsets())
                Picker("Area", selection: Binding(get: { p.radius }, set: { place?.radius = $0 })) {
                    Text("Small (100 m)").tag(100.0)
                    Text("Medium (150 m)").tag(150.0)
                    Text("Large (300 m)").tag(300.0)
                    Text("Neighborhood (1 km)").tag(1000.0)
                    if ![100.0, 150.0, 300.0, 1000.0].contains(p.radius) { Text("\(Int(p.radius)) m").tag(p.radius) }
                }
                Button("Remove place", role: .destructive) { place = nil }
            } else {
                Button { choosing = true } label: { Label("Remind me at a place", systemImage: "mappin.and.ellipse") }
            }
        } header: {
            Text("Location")
        } footer: {
            if place != nil {
                Text("Reminds you every time you \(place!.arriving ? "arrive" : "leave") until it's done, even when the app is closed.")
            }
        }
        .sheet(isPresented: $choosing) {
            PlacePicker { picked in
                var p = picked
                if let old = place { p.on = old.on; p.radius = old.radius }
                place = p
            }
        }
    }
}

extension Place {
    var coordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: lat, longitude: lng) }
}
