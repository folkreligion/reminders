/**
 * Screenshots sent to Media: decide which section they belong in (a book,
 * movie, show, something to buy, or a website) and which links to add.
 * Runs in the browser and on the server.
 */
import { candidateLines, lookupScreenshot, matchNotes, type Link, type Suggestion } from "./lookup";

export type MediaSection = "book" | "movie" | "show" | "music" | "buy" | "website";

export const SECTION_LABEL: Record<MediaSection, string> = {
  book: "Book",
  movie: "Movie",
  show: "TV show",
  music: "Music",
  buy: "Thing to buy",
  website: "Website",
};

/** Section names in a Media category, by what they hold. */
const SECTION_NAME: Record<MediaSection, RegExp> = {
  book: /\b(books?|read|reading|novels?)\b/i,
  movie: /\b(movies?|films?|cinema)\b/i,
  show: /\b(tv|shows?|series|television)\b/i,
  music: /\b(music|albums?|songs?|bands?|artists?|listen|hear|records?|vinyl)\b/i,
  buy: /\b(buy|shop|shopping|wish ?list|wants?|gifts?|purchase)\b/i,
  website: /\b(web|websites?|sites?|links?|articles?|check out)\b/i,
};

export function sectionOfName(name: string): MediaSection | null {
  for (const k of Object.keys(SECTION_NAME) as MediaSection[]) if (SECTION_NAME[k].test(name)) return k;
  return null;
}

type Cat = { id: string; name: string; kind: string; parentId: string | null };

/** The Media category a reminder is going to, if it's Media or one of its sections. */
export function mediaRoot<C extends Cat>(cats: C[], categoryId: string | null): C | null {
  const c = categoryId ? cats.find((x) => x.id === categoryId) : null;
  if (!c) return null;
  if (c.kind === "media" && !c.parentId) return c;
  const p = c.parentId ? cats.find((x) => x.id === c.parentId) : null;
  return p && p.kind === "media" ? p : null;
}

/** Where a sorted screenshot goes: the matching section of Media, else Media itself. */
export function sectionTarget(cats: Cat[], rootId: string, section: MediaSection): string {
  const sec = cats.find((c) => c.parentId === rootId && sectionOfName(c.name) === section);
  return sec?.id ?? rootId;
}

const URL_RE = /\bhttps?:\/\/[^\s<>"')]+/i;
// A bare domain such as "patagonia.com" or "www.nytimes.com/2026/…".
const DOMAIN_RE = /\b((?:www\.)?[a-z0-9][a-z0-9-]{1,62}\.(?:com|org|net|io|co|us|uk|ca|shop|store|app|dev|edu|gov|me|tv|ai)(?:\.[a-z]{2})?)(\/[^\s<>"')]*)?/i;
const NOT_SITES = /(^|\.)(amazon|google|apple|icloud|gmail|instagram|facebook|tiktok|twitter|x|youtube)\./i;

/** A web address in the text, as a full URL. */
export function siteIn(text: string): string | null {
  const u = text.match(URL_RE)?.[0];
  if (u) return u.replace(/[.,;:!?]+$/, "");
  const d = text.match(DOMAIN_RE);
  return d ? `https://${d[1].toLowerCase()}${(d[2] ?? "").replace(/[.,;:!?]+$/, "")}` : null;
}

/** Prices, carts and shipping: a product page or shopping screenshot. */
export function looksLikeShopping(text: string): boolean {
  const t = text.toLowerCase();
  let score = 0;
  if (/(\$|£|€|usd)\s?\d{1,5}([.,]\d{2})?\b/.test(t)) score += 2;
  if (/\b(add to (cart|bag|basket)|buy (it )?now|add to wish ?list|in stock|out of stock|free (shipping|delivery|returns)|checkout|ships (in|from)|prime|subscribe & save|select size|quantity|qty)\b/.test(t)) score += 2;
  if (/\b(price|sale|% off|deal|coupon|ratings?|reviews?|sold by|brand|color|size)\b/.test(t)) score += 1;
  if (/\b(amazon|etsy|target|walmart|best buy|costco|ebay|wayfair|ikea|shop)\b/.test(t)) score += 1;
  return score >= 3;
}

export const amazonSearch = (q: string) => `https://www.amazon.com/s?k=${encodeURIComponent(q)}`;
const googleShopping = (q: string) => `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(q)}`;
const googleSearch = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;

/** Places to buy something, with its own site first when the screenshot shows one. */
export function shoppingLinks(name: string, site: string | null): Link[] {
  const out: Link[] = [];
  if (site && !NOT_SITES.test(new URL(site).hostname)) out.push({ label: "Website", url: site });
  out.push({ label: "Amazon", url: amazonSearch(name) });
  out.push({ label: "Compare prices", url: googleShopping(name) });
  if (!out.some((l) => l.label === "Website")) out.push({ label: "Find the website", url: googleSearch(`${name} official site`) });
  return out;
}

export type Sorted = {
  section: MediaSection | null;
  title: string;
  /** Notes to start the reminder with (details line and link lines). */
  notes: string;
  links: Link[];
  /** The main link, saved on the reminder. */
  url: string | null;
  /** A book cover or movie poster. */
  cover?: string | null;
  /** Book/movie/show matches, for "Not it?". */
  matches: Suggestion[];
};

/** "Thing to buy · Amazon: …" — the notes for a sorted screenshot that isn't a book or movie. */
export function sortedNotes(section: MediaSection, links: Link[]) {
  return [SECTION_LABEL[section], ...links.map((l) => `${l.label}: ${l.url}`)].join("\n");
}

type Fetch = typeof fetch;

/** Work out what a screenshot shows from the text read off it. */
export async function sortScreenshot(text: string, f: Fetch = fetch): Promise<Sorted> {
  const matches = text ? await lookupScreenshot(text, f).catch(() => []) : [];
  const m = matches[0];
  if (m) return { section: m.kind, title: m.title, notes: matchNotes(m), links: m.links, url: m.url || null, cover: m.cover, matches };
  const title = candidateLines(text)[0] ?? "Screenshot";
  const site = siteIn(text);
  if (looksLikeShopping(text)) {
    const links = shoppingLinks(title, site);
    return { section: "buy", title, notes: sortedNotes("buy", links), links, url: links[0].url, matches };
  }
  if (site) {
    let host = site;
    try {
      host = new URL(site).hostname.replace(/^www\./, "");
    } catch {}
    const links = [{ label: host, url: site }];
    return { section: "website", title: title === "Screenshot" ? host : title, notes: sortedNotes("website", links), links, url: site, matches };
  }
  return { section: null, title, notes: "", links: [], url: null, matches };
}
