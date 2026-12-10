import AppIntents
import Foundation

/// "Hey Siri, add to Anchor" (or the Action button / a Shortcut): files a reminder
/// in the Inbox. Dates and #categories are read from the text, like typing it.
struct AddReminderIntent: AppIntent {
    static let title: LocalizedStringResource = "Add to Anchor"
    static let description = IntentDescription("Adds a reminder to your Anchor inbox. Say when, like “call the bank tomorrow at 10”.")
    static let openAppWhenRun = false

    @Parameter(title: "Reminder", requestValueDialog: "What should I remind you about?")
    var text: String

    static var parameterSummary: some ParameterSummary { Summary("Add \(\.$text) to Anchor") }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return .result(dialog: "Nothing to add.") }
        guard API.token != nil else { return .result(dialog: "Open Anchor and sign in first.") }
        do {
            let r = try await API.get(Reminder.self, "/api/reminders", method: "POST", body: ["text": t, "categoryId": NSNull()])
            await Sync.refresh()
            if let due = r.dueText { return .result(dialog: "Added “\(r.title)” for \(due).") }
            return .result(dialog: "Added “\(r.title)” to your inbox.")
        } catch {
            return .result(dialog: "Couldn't add it: \(error.localizedDescription)")
        }
    }
}

struct AnchorShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AddReminderIntent(),
            phrases: [
                "Add to \(.applicationName)",
                "Add a reminder to \(.applicationName)",
                "Remind me with \(.applicationName)",
                "New \(.applicationName) reminder",
            ],
            shortTitle: "Add reminder",
            systemImageName: "plus.circle"
        )
    }
}
