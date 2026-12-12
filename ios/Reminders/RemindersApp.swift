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
    @Bindable private var router = Router.shared

    var body: some View {
        Group {
            if store.signedIn { HomeView() } else { LoginView() }
        }
        .fontDesign(.rounded)
        .tint(Theme.tide)
        // A reminder's details, from any screen or a notification.
        .sheet(item: $router.editing) { t in
            NavigationStack { ReminderEditor(id: t.id) }
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
        .sheet(item: $router.adding) { AddSheet(target: $0) }
        .sheet(isPresented: $router.summary) { SummaryView() }
        .sheet(item: $router.group) { GroupView(ids: $0.ids) }
        .onChange(of: router.dueAnchor) { _, a in
            guard let a else { return }
            router.dueAnchor = nil
            let ids = store.sameTime(a.id)
            if ids.count > 1 {
                if router.group == nil { router.editing = nil; router.group = GroupTarget(ids: ids) }
            } else if a.tapped {
                router.editing = EditTarget(id: a.id)
            }
        }
        .task {
            API.shareSignIn()
            if store.signedIn {
                await Notifications.shared.requestPermission()
                await store.load()
            }
        }
    }
}
