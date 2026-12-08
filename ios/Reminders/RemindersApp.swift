import SwiftUI
import BackgroundTasks

@main
struct RemindersApp: App {
    @State private var store = Store()
    @Environment(\.scenePhase) private var phase

    init() {
        Notifications.shared.setUp()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(Router.shared)
                .onReceive(NotificationCenter.default.publisher(for: .remindersChanged)) { _ in
                    Task { await store.load() }
                }
        }
        .onChange(of: phase) { _, now in
            if now == .active { Task { await store.load() } }
            if now == .background { Self.scheduleRefresh() }
        }
        .backgroundTask(.appRefresh("refresh")) {
            // Picks up reminders added on the computer so their notifications are set on the phone.
            await store.load()
            Self.scheduleRefresh()
        }
    }

    nonisolated static func scheduleRefresh() {
        let req = BGAppRefreshTaskRequest(identifier: "refresh")
        req.earliestBeginDate = Date().addingTimeInterval(30 * 60)
        try? BGTaskScheduler.shared.submit(req)
    }
}

struct RootView: View {
    @Environment(Store.self) private var store

    var body: some View {
        Group {
            if store.signedIn { HomeView() } else { LoginView() }
        }
        .task {
            if store.signedIn {
                await Notifications.shared.requestPermission()
                await store.load()
            }
        }
    }
}
