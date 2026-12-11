// Turns the text read from a screenshot into a book / movie / show suggestion,
// using free sources that need no key: Open Library (books) and Wikipedia
// (movies, shows, and well-known books).
//
// Runs in the browser as well as on the server. Wikipedia rate-limits shared
// server IPs, so the app does lookups from your own device when it can.

export type Kind = "book" | "movie" | "show";

export type Suggestion = {
  title: string;
  creator: string | null; // author or director
  year: number | null;
  kind: Kind;
  url: string; // the main link (first of links)
  links: Link[]; // e.g. Goodreads and Wikipedia for a book
  score: number; // 0..~1.5, higher is a better match
};

export type Link = { label: string; url: string };

const LINK_ORDER = ["Goodreads", "IMDb", "Wikipedia", "Open Library"];

/** A label for a link in notes, from its address. */
export function linkLabel(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host.endsWith("goodreads.com")) return "Goodreads";
    if (host.endsWith("wikipedia.org")) return "Wikipedia";
    if (host.endsWith("openlibrary.org")) return "Open Library";
    if (host.endsWith("imdb.com")) return "IMDb";
    if (host.endsWith("letterboxd.com")) return "Letterboxd";
    return host;
  } catch {
    return "Link";
  }
}

const goodreadsSearch = (title: string, creator: string | null) =>
  `https://www.goodreads.com/search?q=${encodeURIComponent([title, creator].filter(Boolean).join(" "))}`;

const UA = "RemindersApp/1.0 (personal reminders app)";

// Words from app chrome (Instagram, TikTok, Goodreads, Netflix, Apple Books…)
// that show up in screenshots but are never the title.
const UI_WORDS = new Set(
  (
    "follow following followers like likes liked share reply replies send comment comments more search home library " +
    "add buy sample read reading want rate rating ratings review reviews watch trailer play resume download episodes " +
    "seasons season cancel done edit back next save saved post posts message messages profile see all for you explore " +
    "reels shop notifications settings menu open get view translate sponsored suggested original audio new now live " +
    "instagram tiktok goodreads netflix youtube threads twitter reddit letterboxd imdb hulu max prime video kindle audible " +
    "storygraph pinterest facebook lte 5g 4g wifi am pm min hr"
  ).split(" "),
);

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const tokens = (s: string) => norm(s).split(" ").filter(Boolean);
const STOP = new Set("a an the of to and or in on at for is it this that you i my me so".split(" "));

/** Lines of the screenshot text that could be a title, best guesses first. */
export function candidateLines(text: string, max = 5): string[] {
  const good: string[] = [];
  for (let line of text.split(/\r?\n/)) {
    line = line
      .replace(/^[\s\-–—•·*>|"'“”‘’]+|[\s\-–—•·*|"'“”‘’:]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (line.length < 2 || line.length > 70) continue;
    const letters = (line.match(/\p{L}/gu) ?? []).length;
    if (letters < 2 || letters / line.length < 0.6) continue; // mostly digits/symbols: clock, battery, counts
    if (/https?:|www\.|\.com\b|@\w/i.test(line)) continue;
    if (/^[\w.]*[_.\d][\w.]*$/.test(line) && !/\s/.test(line)) continue; // a username like booktok_jen
    if (/^\d{1,2}:\d{2}/.test(line)) continue;
    const words = tokens(line);
    const content = words.filter((w) => !STOP.has(w));
    if (!content.length || content.every((w) => UI_WORDS.has(w) || /^\d+[km]?$/.test(w))) continue;
    if (words.length > 9) continue; // a sentence, not a title
    if (!good.some((g) => norm(g) === norm(line))) good.push(line);
  }
  // A title sometimes wraps onto two lines: also try the first lines joined.
  const out = good.slice(0, max);
  if (good.length >= 2 && tokens(good[0] + " " + good[1]).length <= 9) out.splice(1, 0, `${good[0]} ${good[1]}`);
  return out.slice(0, max);
}

/** Dice overlap of two titles' words, 0..1. */
export function similarity(a: string, b: string) {
  const strip = (s: string) => tokens(s).filter((w) => w !== "the" && w !== "a" && w !== "an");
  const A = strip(a);
  const B = strip(b);
  if (!A.length || !B.length) return 0;
  const setB = new Set(B);
  const hit = A.filter((w) => setB.has(w)).length;
  return (2 * hit) / (A.length + B.length);
}

/** "Oppenheimer (2023 film)" → "Oppenheimer" */
const cleanWikiTitle = (t: string) => t.replace(/\s*\([^)]*\)\s*$/, "").trim();

export function kindFromDescription(d: string): Kind | null {
  if (/\b(television|tv|web|streaming|animated|anime)\s+(series|show|miniseries)\b|\bminiseries\b|\bsitcom\b|\banime\b/i.test(d)) return "show";
  if (/\b(film|movie|documentary)\b/i.test(d) && !/\bfilm(maker|making)\b|\bcomposer\b|\bactor\b|\bactress\b|\bdirector\b(?! of)/i.test(d)) return "movie";
  if (/\b(novel|novella|book|memoir|non-?fiction|short story collection|graphic novel|manga|poetry collection)\b/i.test(d)) return "book";
  return null;
}

type Fetch = typeof fetch;

async function getJson(f: Fetch, url: string, ms: number): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    // In the browser, send a plain request: custom headers trigger a CORS
    // preflight that Open Library refuses.
    const headers: Record<string, string> = typeof window === "undefined" ? { "user-agent": UA } : {};
    const res = await f(url, { headers, signal: ctrl.signal });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

type Found = Omit<Suggestion, "score" | "url"> & { boost: number; wikidata?: string };

async function searchOpenLibrary(f: Fetch, q: string): Promise<Found[]> {
  const url = `https://openlibrary.org/search.json?title=${encodeURIComponent(q)}&limit=4&fields=key,title,author_name,first_publish_year,edition_count,id_goodreads`;
  const data = (await getJson(f, url, 4000)) as {
    docs?: {
      key: string;
      title: string;
      author_name?: string[];
      first_publish_year?: number;
      edition_count?: number;
      id_goodreads?: string[];
    }[];
  } | null;
  return (data?.docs ?? []).map((d) => ({
    title: d.title,
    creator: d.author_name?.[0] ?? null,
    year: d.first_publish_year ?? null,
    kind: "book" as const,
    links: [
      {
        label: "Goodreads",
        // Any edition's page leads to the book; without an id, a Goodreads search.
        url: d.id_goodreads?.[0]
          ? `https://www.goodreads.com/book/show/${d.id_goodreads[0]}`
          : goodreadsSearch(d.title, d.author_name?.[0] ?? null),
      },
    ],
    // Popular books have many editions; obscure same-name ones have one or two.
    boost: Math.min(0.25, Math.log10((d.edition_count ?? 1) + 1) * 0.1),
  }));
}

async function searchWikipedia(f: Fetch, q: string): Promise<Found[]> {
  const url =
    "https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=6&prop=description|pageprops&ppprop=wikibase_item&format=json&formatversion=2&origin=*&gsrsearch=" +
    encodeURIComponent(q);
  const data = (await getJson(f, url, 4000)) as {
    query?: { pages?: { title: string; description?: string; index: number; pageprops?: { wikibase_item?: string } }[] };
  } | null;
  const pages = (data?.query?.pages ?? []).sort((a, b) => a.index - b.index);
  const out: Found[] = [];
  for (const p of pages) {
    const d = p.description ?? "";
    const kind = kindFromDescription(d);
    if (!kind) continue;
    const by = d.match(/\b(?:by|directed by|written by|created by)\s+([^,;()]+?)(?:\s+and\s|\s*$|[,;(])/i)?.[1]?.trim() ?? null;
    const year = Number(d.match(/\b(1[89]\d{2}|20\d{2})\b/)?.[1]) || null;
    out.push({
      title: cleanWikiTitle(p.title),
      creator: by,
      year,
      kind,
      links: [{ label: "Wikipedia", url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}` }],
      boost: 0.25, // has a Wikipedia article: well known
      wikidata: p.pageprops?.wikibase_item,
    });
  }
  return out;
}

/**
 * Best guesses for what a screenshot is about, best first. Empty when nothing
 * matches well enough to suggest.
 */
export async function lookupScreenshot(text: string, f: Fetch = fetch): Promise<Suggestion[]> {
  const cands = candidateLines(text);
  if (!cands.length) return [];
  const full = norm(text);
  const hint = kindHint(full);
  const results = await Promise.all(
    cands.map(async (c, i) => {
      const [ol, wp] = await Promise.all([searchOpenLibrary(f, c), searchWikipedia(f, c)]);
      return [...ol, ...wp].map((s) => ({ s, cand: c, rank: i }));
    }),
  );

  const best = new Map<string, Omit<Suggestion, "url"> & { wikidata?: string }>();
  // Every result for the same book/title, so links from each source can be combined.
  const same = new Map<string, Found[]>();
  for (const { s, cand, rank } of results.flat()) {
    let score = similarity(s.title, cand);
    if (score < 0.5) continue;
    // The whole title appears in the screenshot.
    if (full.includes(norm(s.title))) score += 0.15;
    // The author/director's name appears in the screenshot: strong signal.
    const surname = s.creator ? tokens(s.creator).at(-1) : null;
    const creatorShown = !!surname && surname.length > 2 && full.split(" ").includes(surname);
    if (creatorShown) score += 0.35;
    // Lots of books share a title with a movie. A book needs backing up: its
    // author on screen, or the screenshot looking like a book page.
    if (s.kind === "book" && !creatorShown) score -= hint === "book" ? 0 : hint ? 0.5 : 0.4;
    if (s.year && full.includes(String(s.year))) score += 0.05;
    score += s.boost;
    if (hint && s.kind === hint) score += 0.15;
    score -= rank * 0.03; // earlier lines are more likely the title
    const key = `${s.kind === "book" ? "book" : "screen"}:${norm(s.title)}`;
    same.set(key, [...(same.get(key) ?? []), s]);
    const prev = best.get(key);
    // Prefer the better score; on a tie keep the one with more details.
    if (!prev || score > prev.score + 0.01 || (Math.abs(score - prev.score) <= 0.01 && !prev.creator && s.creator)) {
      const { boost: _b, ...rest } = s; // eslint-disable-line @typescript-eslint/no-unused-vars
      best.set(key, { ...rest, score: Math.round(score * 100) / 100 });
    }
  }
  const top = [...best.entries()]
    .filter(([, s]) => s.score >= 0.9)
    .sort(([, a], [, b]) => b.score - a.score)
    .slice(0, 3);
  return Promise.all(
    top.map(async ([key, s]) => {
      const all = same.get(key) ?? [];
      // Books: Goodreads + Wikipedia when both exist. Same title by a different
      // author is a different book, so only merge when the authors agree.
      const surname = (c: string | null) => (c ? tokens(c).at(-1) : null);
      const links = new Map<string, string>();
      for (const x of [s, ...all]) {
        if (x !== s && x.creator && s.creator && surname(x.creator) !== surname(s.creator)) continue;
        for (const l of x.links) if (!links.has(l.label)) links.set(l.label, l.url);
      }
      if (s.kind === "book" && !links.has("Goodreads")) links.set("Goodreads", goodreadsSearch(s.title, s.creator));
      if (s.kind !== "book") {
        // Movies and shows: the IMDb page, via the Wikipedia article's Wikidata entry.
        const qid = s.wikidata ?? all.find((x) => x.wikidata && x.kind !== "book")?.wikidata;
        const imdb = qid ? await imdbId(f, qid) : null;
        links.set("IMDb", imdb ? `https://www.imdb.com/title/${imdb}/` : imdbSearch(s.title, s.year));
      }
      const list = [...links].map(([label, url]) => ({ label, url }));
      list.sort((a, b) => (LINK_ORDER.indexOf(a.label) + 1 || 99) - (LINK_ORDER.indexOf(b.label) + 1 || 99));
      const { wikidata: _w, ...rest } = s; // eslint-disable-line @typescript-eslint/no-unused-vars
      return { ...rest, creator: s.creator ?? all.find((x) => x.creator)?.creator ?? null, links: list, url: list[0].url };
    }),
  );
}

const imdbSearch = (title: string, year: number | null) =>
  `https://www.imdb.com/find/?q=${encodeURIComponent([title, year].filter(Boolean).join(" "))}`;

/** IMDb id (tt…) stored on a Wikidata entry, if any. */
async function imdbId(f: Fetch, qid: string): Promise<string | null> {
  if (!/^Q\d+$/.test(qid)) return null;
  const url = `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${qid}&property=P345&format=json&origin=*`;
  const data = (await getJson(f, url, 4000)) as { claims?: { P345?: { mainsnak?: { datavalue?: { value?: string } } }[] } } | null;
  const id = data?.claims?.P345?.map((c) => c.mainsnak?.datavalue?.value).find((v) => v && /^tt\d+$/.test(v));
  return id ?? null;
}

/** Words around the title that say what kind of thing it is. */
export function kindHint(full: string): Kind | null {
  const has = (re: RegExp) => re.test(full);
  if (has(/\b(season|seasons|episode|episodes|series|tv ?14|tv ?ma|tv ?pg|s\d+ ?e\d+)\b/)) return "show";
  if (has(/\b(movie|film|trailer|cinema|theaters|theatres|pg ?13|rated r|\d h \d+ ?m|\dh \d+m|runtime|director)\b/)) return "movie";
  if (has(/\b(book|books|novel|read|reading|author|pages|paperback|hardcover|kindle|audiobook|goodreads|booktok|tbr)\b/)) return "book";
  return null;
}

/** "The Unhaunting by Micaiah Johnson" → title and author. */
export function splitByAuthor(text: string): { title: string; creator: string | null } {
  const m = text.trim().match(/^(.+?)\s+by\s+(\p{Lu}[\p{L}.'’-]*(?:\s+\p{Lu}[\p{L}.'’-]*){0,3})\s*$/u);
  return m ? { title: m[1].trim(), creator: m[2].trim() } : { title: text.trim(), creator: null };
}

/**
 * For something no catalog knows yet (a brand-new book, say): save it as a
 * book or movie anyway, with a search link that always works.
 */
export function manualSuggestion(text: string, kind: Kind): Suggestion | null {
  const { title, creator } = splitByAuthor(text);
  if (!title) return null;
  const q = encodeURIComponent([title, creator].filter(Boolean).join(" "));
  const link =
    kind === "book"
      ? { label: "Goodreads", url: `https://www.goodreads.com/search?q=${q}` }
      : { label: "IMDb", url: imdbSearch(title, null) };
  return { title, creator, year: null, kind, links: [link], url: link.url, score: 0 };
}

export const KIND_LABEL: Record<Kind, string> = { book: "Book", movie: "Movie", show: "TV show" };

/** The lines a match adds to a reminder's notes. */
export function matchNotes(s: Pick<Suggestion, "kind" | "creator" | "year" | "links">) {
  return [describeSuggestion(s), ...s.links.map((l) => `${l.label}: ${l.url}`)].join("\n");
}

/** Links in a reminder's notes, with labels, for buttons. */
export function linksInNotes(notes: string): Link[] {
  const seen = new Set<string>();
  const out: Link[] = [];
  // "Amazon: https://…" lines keep their label; other links are named by site.
  for (const m of notes.matchAll(/(?:^([\w ]{1,30}): )?(https?:\/\/[^\s<>"')]+)/gm)) {
    const url = m[2].replace(/[.,;:!?]+$/, "");
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ label: m[1]?.trim() || linkLabel(url), url });
  }
  return out;
}

/**
 * The links to show on a reminder's row: its own website (named "Recipe" in
 * Recipes) and then every link in its notes (IMDb, Wikipedia, Amazon…).
 */
export function rowLinks(r: { url: string | null; notes: string }, kind?: string | null): Link[] {
  const out: Link[] = [];
  if (r.url) {
    const named = linkLabel(r.url);
    out.push({ label: kind === "recipes" ? "Recipe" : named.includes(".") ? "Website" : named, url: r.url });
  }
  for (const l of linksInNotes(r.notes)) if (!out.some((o) => o.url === l.url)) out.push(l);
  return out.slice(0, 6);
}

/** The first line of notes that isn't just a link, for a row's preview. */
export function notesPreview(notes: string): string {
  return notes.split("\n").map((l) => l.trim()).find((l) => l && !/^(?:[\w ]{1,30}: )?https?:\/\/\S+$/.test(l)) ?? "";
}

/** One-line summary for a reminder's notes, e.g. "Book · Andy Weir · 2021". */
export function describeSuggestion(s: Pick<Suggestion, "kind" | "creator" | "year">) {
  return [KIND_LABEL[s.kind], s.creator, s.year].filter(Boolean).join(" · ");
}

/** A book/movie/show's details at the top of its notes: "Book · Author · 2021" and link lines. */
export type MediaHead = { kind: Kind; creator: string | null; year: number | null; links: Link[] };

const HEAD_RE = /^(Book|Movie|TV show)( · .*)?$/;
const LABEL_KIND: Record<string, Kind> = { Book: "book", Movie: "movie", "TV show": "show" };

/** Separate the details a match wrote from what the person wrote. */
export function splitMediaNotes(notes: string): { head: MediaHead | null; rest: string } {
  const lines = notes.split("\n");
  const m = (lines[0] ?? "").trim().match(HEAD_RE);
  if (!m) return { head: null, rest: notes };
  const parts = lines[0].trim().split(" · ").slice(1);
  const year = parts.length && /^\d{4}$/.test(parts.at(-1)!) ? Number(parts.pop()) : null;
  const head: MediaHead = { kind: LABEL_KIND[m[1]], creator: parts.join(" · ") || null, year, links: [] };
  let i = 1;
  for (; i < lines.length; i++) {
    const l = lines[i].trim().match(/^(?:([\w ]+): )?(https?:\/\/\S+)$/);
    if (!l) break;
    head.links.push({ label: l[1] ?? linkLabel(l[2]), url: l[2] });
  }
  return { head, rest: lines.slice(i).join("\n").trim() };
}

export function joinMediaNotes(head: MediaHead | null, rest: string) {
  if (!head) return rest;
  const top = matchNotes(head);
  return rest.trim() ? `${top}\n\n${rest.trim()}` : top;
}

/**
 * After the title or author changes: search links follow the new name (exact
 * pages stay as they are), and a book always has a Goodreads link.
 */
export function refreshSearchLinks(head: MediaHead, title: string): MediaHead {
  let links = head.links.map((l) => {
    if (l.label === "Goodreads" && l.url.includes("/search?")) return { ...l, url: goodreadsSearch(title, head.creator) };
    if (l.label === "IMDb" && l.url.includes("/find/")) return { ...l, url: imdbSearch(title, head.year) };
    return l;
  });
  if (head.kind === "book" && !links.some((l) => l.label === "Goodreads"))
    links = [{ label: "Goodreads", url: goodreadsSearch(title, head.creator) }, ...links];
  if (head.kind !== "book" && !links.some((l) => l.label === "IMDb"))
    links = [{ label: "IMDb", url: imdbSearch(title, head.year) }, ...links];
  return { ...head, links };
}

/**
 * A new book/movie/show: "The Strangers by Naomi Alderman" typed into a book
 * list, or a title plus the author typed in its own box → title, and notes
 * with the author and a search link.
 */
export function mediaFromTyped(text: string, kind: Kind = "book", creator?: string | null): { title: string; notes: string } | null {
  // Only books split on "by": movie titles use it too ("Stand by Me").
  const split = creator?.trim()
    ? { title: text.trim(), creator: creator.trim() }
    : kind === "book"
      ? splitByAuthor(text)
      : { title: text.trim(), creator: null };
  if (!split.creator || !split.title) return null;
  const h = refreshSearchLinks({ kind, creator: split.creator, year: null, links: [] }, split.title);
  return { title: split.title, notes: joinMediaNotes(h, "") };
}
export const bookFromTyped = (text: string) => mediaFromTyped(text, "book");

/** What a list category holds, going by its name: Books, Movies, TV. */
export function mediaKindOf(c: { kind: string; name: string } | null | undefined): Kind | null {
  if (!c || (c.kind !== "list" && c.kind !== "media")) return null;
  if (/\b(books?|read|reading|to read|novels?)\b/i.test(c.name)) return "book";
  if (/\b(movies?|films?|cinema)\b/i.test(c.name)) return "movie";
  if (/\b(tv|shows?|series|television)\b/i.test(c.name)) return "show";
  return null;
}
export const isBookCategory = (c: { kind: string; name: string } | null | undefined) => mediaKindOf(c) === "book";
