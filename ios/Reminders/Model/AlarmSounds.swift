import AVFoundation
import Foundation

/// Alarm sounds, the same as the website's (scripts/make-alarm-sounds.mjs makes both).
enum AlarmSounds {
    static let all: [(key: String, label: String)] = [
        ("classic", "Classic beeps"), ("digital", "Digital"), ("chimes", "Chimes"),
        ("gentle", "Gentle marimba"), ("beacon", "Beacon"), ("siren", "Siren"),
    ]

    /// The chosen sound, remembered on the phone so alarms can use it offline.
    static var current: String {
        get { UserDefaults.standard.string(forKey: "alarmSound") ?? "classic" }
        set { UserDefaults.standard.set(newValue, forKey: "alarmSound") }
    }

    static func file(_ key: String) -> String {
        "alarm-\(all.contains { $0.key == key } ? key : "classic").wav"
    }

    @MainActor private static var player: AVAudioPlayer?

    /// Plays a few seconds of a sound in Settings.
    @MainActor static func preview(_ key: String) {
        guard let url = Bundle.main.url(forResource: "alarm-\(key)", withExtension: "wav") else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        player = try? AVAudioPlayer(contentsOf: url)
        player?.numberOfLoops = 1
        player?.play()
    }
}
