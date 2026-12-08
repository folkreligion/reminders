import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy · Reminders" };

/** Public page: the App Store links here. */
export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10 text-[15px] leading-relaxed text-gray-800 dark:text-gray-200">
      <h1 className="mb-1 text-2xl font-semibold">Privacy policy</h1>
      <p className="mb-6 text-sm text-gray-500">Last updated December 8, 2026</p>

      <h2 className="mt-6 mb-2 text-lg font-semibold">What we keep</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Your email address and a scrambled (hashed) form of your password, to sign you in.</li>
        <li>What you add: reminders, notes, categories, dates, alerts and any photos you attach.</li>
        <li>Your time zone and settings, so reminders go off at the right time.</li>
        <li>If you turn on notifications in a browser, the address your browser gives us for sending them.</li>
      </ul>

      <h2 className="mt-6 mb-2 text-lg font-semibold">What we don&apos;t do</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>No ads, no tracking across apps or websites, no analytics profiles.</li>
        <li>We never sell or share your information with anyone for marketing.</li>
        <li>Location, if you use place-based reminders, stays on your phone. Only the places you choose are saved.</li>
      </ul>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Services involved</h2>
      <p>
        The app runs on Vercel (hosting) and Neon (database), which store data on our behalf. When you look up a book,
        movie or show, its title is sent to Open Library, Wikipedia or Wikidata to find details. Notifications are
        delivered through Apple or your browser&apos;s push service.
      </p>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Deleting your data</h2>
      <p>
        Settings → Delete account erases your account and everything in it right away, in the app or on the web.
        Completing or deleting a reminder removes it from your lists; deleted reminders are erased.
      </p>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Children</h2>
      <p>The app isn&apos;t meant for children under 13, and we don&apos;t knowingly collect their information.</p>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Changes and questions</h2>
      <p>
        If this policy changes, the date above changes too. Questions? Use the support link on the app&apos;s App Store
        page.
      </p>
    </main>
  );
}
