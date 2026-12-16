import SwiftUI
import UserNotifications

struct SettingsView: View {
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var permission: UNAuthorizationStatus = .notDetermined
    @State private var allDay = Date()
    @State private var confirmSignOut = false
    @State private var confirmDelete = false
    @State private var deleteText = ""
    @State private var alarmsOn = Alarms.shared.authorized
    private var places: Places { Places.shared }

    var body: some View {
        Form {
            Section {
                switch permission {
                case .authorized, .provisional, .ephemeral:
                    Label("Notifications are on", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
                case .denied:
                    Label("Notifications are off", systemImage: "bell.slash").foregroundStyle(.red)
                    Button("Turn on in Settings") {
                        if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                    }
                default:
                    Button("Allow notifications") {
                        Task {
                            await Notifications.shared.requestPermission()
                            permission = await Notifications.shared.permissionStatus()
                            store.reschedule()
                        }
                    }
                }
            } header: { Text("Notifications") }

            Section {
                if alarmsOn {
                    Label("Alarms are on", systemImage: "alarm.fill").foregroundStyle(.green)
                } else if Alarms.shared.denied {
                    Label("Alarms are off", systemImage: "alarm").foregroundStyle(.red)
                    Button("Turn on in Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                } else {
                    Button("Allow alarms") {
                        Task {
                            alarmsOn = await Alarms.shared.requestPermission()
                            store.reschedule()
                        }
                    }
                }
            } header: {
                Text("Alarms")
            } footer: {
                Text("Reminders marked Alarm ring like the Clock app, even on silent, until you tap Done or Snooze (\(Alarms.snoozeMinutes) min).")
            }

            Section {
                if places.allowed {
                    Label("Location reminders are on", systemImage: "location.fill").foregroundStyle(.green)
                } else if places.denied {
                    Label("Location is off", systemImage: "location.slash").foregroundStyle(.red)
                    Button("Turn on in Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                    }
                } else {
                    Button("Allow location reminders") {
                        Task { if await places.requestPermission() { store.reschedule() } }
                    }
                }
            } header: {
                Text("Places")
            } footer: {
                Text("“While using the app” is enough. Your location stays on your phone; only the places you pick are saved.")
            }

            Section {
                Toggle("Nudge new reminders", isOn: Binding(
                    get: { store.prefs.autoNudge ?? false },
                    set: { v in Task { await store.savePrefs(["autoNudge": v]) { $0.autoNudge = v } } }
                ))
                Picker("Nudge every", selection: Binding(
                    get: { store.prefs.nudgeMinutes ?? 60 },
                    set: { v in Task { await store.savePrefs(["nudgeMinutes": v]) { $0.nudgeMinutes = v } } }
                )) {
                    ForEach(Nudge.choices, id: \.self) { Text(Nudge.label($0)).tag($0) }
                }
            } header: {
                Text("Nudges")
            } footer: {
                Text("When on, anything with a time keeps reminding you until you check it off. You can still turn it off per reminder. Shared with the website.")
            }

            MorningSection()

            Section {
                ForEach(AlarmSounds.all, id: \.key) { s in
                    HStack {
                        Button {
                            Task { await store.savePrefs(["alarmSound": s.key]) { $0.alarmSound = s.key } ; store.reschedule() }
                            AlarmSounds.preview(s.key)
                        } label: {
                            HStack {
                                Text(s.label).foregroundStyle(.primary)
                                Spacer()
                                if (store.prefs.alarmSound ?? "classic") == s.key { Image(systemName: "checkmark").foregroundStyle(Theme.tide) }
                            }
                        }
                        Button { AlarmSounds.preview(s.key) } label: { Image(systemName: "play.circle") }
                            .buttonStyle(.borderless)
                            .accessibilityLabel("Play \(s.label)")
                    }
                }
            } header: {
                Text("Alarm sound")
            } footer: {
                Text("Used for alarms on this iPhone and on the website.")
            }

            Section {
                Picker("Remind me after", selection: Binding(
                    get: { store.prefs.leftoverDays ?? 4 },
                    set: { v in Task { await store.savePrefs(["leftoverDays": v]) { $0.leftoverDays = v } } }
                )) {
                    ForEach([1, 2, 3, 4, 5, 6, 7, 10, 14], id: \.self) { Text($0 == 1 ? "1 day" : "\($0) days").tag($0) }
                }
            } header: {
                Text("Leftovers")
            } footer: {
                Text("Anything added to Leftovers gets a reminder this many days later. Change it per item in its details.")
            }

            Section {
                DatePicker("Remind me at", selection: $allDay, displayedComponents: .hourAndMinute)
                    .onChange(of: allDay) { _, d in
                        let c = Calendar.current.dateComponents([.hour, .minute], from: d)
                        let hhmm = String(format: "%02d:%02d", c.hour ?? 9, c.minute ?? 0)
                        if hhmm != store.me?.allDayTime { Task { await store.setAllDayTime(hhmm) } }
                    }
            } header: {
                Text("All-day reminders")
            } footer: {
                Text("Reminders without a time go off at this time on their day. Early alerts like “1 day before” use it too.")
            }

            HomeSectionsSettings()

            Section {
                if let address = store.me?.inboxEmail {
                    LabeledContent("Send to") {
                        Text(address).font(.footnote.monospaced()).textSelection(.enabled)
                    }
                    Button("Copy address", systemImage: "doc.on.doc") { UIPasteboard.general.string = address; store.toast = "Copied" }
                } else {
                    Text("Not set up yet.").foregroundStyle(.secondary)
                }
                Text("Or say “Hey Siri, add to Anchor”.").foregroundStyle(.secondary)
            } header: {
                Text("Add by email or text")
            } footer: {
                Text("Email this address, with the reminder as the subject, and it lands in your Inbox. Dates and #categories work like typing. Save it as a contact named Anchor to text it quickly.")
            }

            Section("Account") {
                if let email = store.me?.email { LabeledContent("Signed in as", value: email) }
                Button("Sign out") { confirmSignOut = true }
                Button("Delete account…", role: .destructive) { confirmDelete = true }
            }

            Section {
                Link("Open on the web", destination: API.baseURL)
                Link("Privacy policy", destination: API.baseURL.appending(path: "privacy"))
            }
        }
        .navigationTitle("Settings")
        .task {
            permission = await Notifications.shared.permissionStatus()
            if let (h, m) = Alerts.parseHHMM(store.me?.allDayTime ?? "09:00") {
                allDay = Calendar.current.date(bySettingHour: h, minute: m, second: 0, of: Date()) ?? Date()
            }
        }
        .confirmationDialog("Sign out?", isPresented: $confirmSignOut, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) { store.signOut() }
        }
        .alert("Delete your account?", isPresented: $confirmDelete) {
            TextField("Type delete", text: $deleteText)
                .textInputAutocapitalization(.never)
            Button("Delete forever", role: .destructive) {
                guard deleteText.lowercased() == "delete" else { deleteText = ""; return }
                deleteText = ""
                Task { try? await store.deleteAccount() }
            }
            Button("Cancel", role: .cancel) { deleteText = "" }
        } message: {
            Text("All your reminders, categories and photos are erased. This can't be undone. Type “delete” to confirm.")
        }
    }
}

/// Settings: the morning summary's time and the city for its weather.
struct MorningSection: View {
    @Environment(Store.self) private var store
    @State private var city = ""
    struct City: Hashable { var place: String; var lat: Double; var lng: Double }
    @State private var found: [City] = []
    @State private var locating = false

    private var m: MorningPrefs { store.prefs.morning ?? MorningPrefs(on: false, time: "07:30") }

    private func save(_ change: (inout MorningPrefs) -> Void) {
        var next = m
        change(&next)
        let json = next.json
        Task { await store.savePrefs(["morning": json]) { $0.morning = next }; store.reschedule() }
    }

    var body: some View {
        Section {
            Toggle("Morning summary", isOn: Binding(get: { m.on }, set: { v in save { $0.on = v } }))
            DatePicker("At", selection: Binding(
                get: {
                    let (h, mm) = Alerts.parseHHMM(m.time) ?? (7, 30)
                    return Calendar.current.date(bySettingHour: h, minute: mm, second: 0, of: Date()) ?? Date()
                },
                set: { d in
                    let c = Calendar.current.dateComponents([.hour, .minute], from: d)
                    let t = String(format: "%02d:%02d", c.hour ?? 7, c.minute ?? 30)
                    if t != m.time { save { $0.time = t } }
                }
            ), displayedComponents: .hourAndMinute)
            LabeledContent("Weather for", value: m.place ?? (m.lat != nil ? "Your location" : "Not set"))
            HStack {
                TextField("City, e.g. Austin", text: $city)
                    .onSubmit { Task { await search() } }
                Button("Find") { Task { await search() } }.buttonStyle(.borderless)
            }
            ForEach(found, id: \.place) { c in
                Button(c.place) {
                    save { $0.lat = c.lat; $0.lng = c.lng; $0.place = c.place }
                    found = []
                    city = ""
                }
            }
            Button(locating ? "Finding you…" : "Use my location", systemImage: "location") {
                locating = true
                Task {
                    if let here = await Places.shared.here() {
                        save { $0.lat = (here.lat * 100).rounded() / 100; $0.lng = (here.lng * 100).rounded() / 100; $0.place = here.address ?? here.name }
                    }
                    locating = false
                }
            }
            .disabled(locating)
        } header: {
            Text("Morning summary")
        } footer: {
            Text("Every morning: what went off and isn't done, focus tasks, today's all-day reminders and the weather. Shared with the website.")
        }
    }

    private func search() async {
        let q = city.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty, var c = URLComponents(string: "https://geocoding-api.open-meteo.com/v1/search") else { return }
        c.queryItems = [.init(name: "name", value: q), .init(name: "count", value: "5")]
        struct Hit: Decodable { var name: String; var admin1: String?; var country_code: String?; var latitude: Double; var longitude: Double }
        struct Res: Decodable { var results: [Hit]? }
        guard let url = c.url, let got = try? await URLSession.shared.data(from: url),
              let res = try? JSONDecoder().decode(Res.self, from: got.0) else { return }
        found = (res.results ?? []).map { h in
            City(place: [h.name, h.admin1, h.country_code].compactMap { $0 }.joined(separator: ", "), lat: h.latitude, lng: h.longitude)
        }
    }
}
