// Turns the text read from a screenshot into a book / movie / show suggestion,
// using free sources: Google Books (when it answers: it limits requests that
// carry no key), Open Library (books) and Wikipedia (movies, shows, and
// well-known books). Only links to real pages are kept: no search pages.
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
  links: Link[]; // e.g. Google Books and Wikipedia for a book
  cover: string | null; // book cover or movie poster
  score: number; // 0..~1.5, higher is a better match
};

export type Link = { label: string; url: string };

const LINK_ORDER = ["Google Books", "IMDb", "Wikipedia", "Open Library", "Goodreads"];

/** A label for a link in notes, from its address. */
export function linkLabel(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host.endsWith("goodreads.com")) return "Goodreads";
    if (host === "books.google.com" || host === "play.google.com") return "Google Books";
    if (host.endsWith("wikipedia.org")) return "Wikipedia";
    if (host.endsWith("openlibrary.org")) return "Open Library";
    if (host.endsWith("imdb.com")) return "IMDb";
    if (host.endsWith("letterboxd.com")) return "Letterboxd";
    return host;
  } catch {
    return "Link";
  }
}

/** A search page rather than the thing itself (older matches saved these). */
export const isSearchLink = (url: string) => /goodreads\.com\/search|imdb\.com\/find|google\.com\/search/.test(url);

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

const https = (u: string | undefined | null) => (u ? u.replace(/^http:\/\//, "https://") : null);

/** "Project Hail Mary: A Novel" → also try "Project Hail Mary". */
function titleSimilarity(title: string, cand: string) {
  const short = title.split(/[:(]/)[0];
  return Math.max(similarity(title, cand), short !== title ? similarity(short, cand) : 0);
}

// Google Books: the best search for books, with covers and a description.
// It refuses most requests without a key, so it is only one of the sources.
async function searchGoogleBooks(f: Fetch, q: string): Promise<Found[]> {
  const key = typeof process !== "undefined" ? process.env?.GOOGLE_BOOKS_API_KEY : undefined;
  const url =
    `https://www.googleapis.com/books/v1/volumes?maxResults=5&printType=books&q=${encodeURIComponent(q)}` +
    "&fields=items(id,volumeInfo(title,authors,publishedDate,imageLinks/thumbnail,ratingsCount))" +
    (key ? `&key=${key}` : "");
  const data = (await getJson(f, url, 4000)) as {
    items?: { id: string; volumeInfo: { title: string; authors?: string[]; publishedDate?: string; imageLinks?: { thumbnail?: string }; ratingsCount?: number } }[];
  } | null;
  return (data?.items ?? []).map((it) => ({
    title: it.volumeInfo.title,
    creator: it.volumeInfo.authors?.[0] ?? null,
    year: Number(it.volumeInfo.publishedDate?.slice(0, 4)) || null,
    kind: "book" as const,
    links: [{ label: "Google Books", url: `https://books.google.com/books?id=${it.id}` }],
    cover: https(it.volumeInfo.imageLinks?.thumbnail),
    boost: 0.05 + Math.min(0.2, Math.log10((it.volumeInfo.ratingsCount ?? 0) + 1) * 0.07),
  }));
}

async function searchOpenLibrary(f: Fetch, q: string, author?: string | null): Promise<Found[]> {
  const url =
    `https://openlibrary.org/search.json?title=${encodeURIComponent(q)}&limit=4&fields=key,title,author_name,first_publish_year,edition_count,cover_i` +
    (author ? `&author=${encodeURIComponent(author)}` : "");
  const data = (await getJson(f, url, 4000)) as {
    docs?: { key: string; title: string; author_name?: string[]; first_publish_year?: number; edition_count?: number; cover_i?: number }[];
  } | null;
  return (data?.docs ?? []).map((d) => ({
    title: d.title,
    creator: d.author_name?.[0] ?? null,
    year: d.first_publish_year ?? null,
    kind: "book" as const,
    // The book's own page there: its description, editions and where to borrow it.
    links: d.key?.startsWith("/works/") ? [{ label: "Open Library", url: `https://openlibrary.org${d.key}` }] : [],
    cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
    // Popular books have many editions; obscure same-name ones have one or two.
    boost: Math.min(0.25, Math.log10((d.edition_count ?? 1) + 1) * 0.1),
  }));
}

async function searchWikipedia(f: Fetch, q: string): Promise<Found[]> {
  const url =
    "https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=6&prop=description|pageprops|pageimages&piprop=thumbnail&pithumbsize=300&ppprop=wikibase_item&format=json&formatversion=2&origin=*&gsrsearch=" +
    encodeURIComponent(q);
  const data = (await getJson(f, url, 4000)) as {
    query?: {
      pages?: { title: string; description?: string; index: number; pageprops?: { wikibase_item?: string }; thumbnail?: { source?: string } }[];
    };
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
      links: [{ label: "Wikipedia", url: wikiUrl(p.title) }],
      cover: p.thumbnail?.source ?? null,
      boost: 0.25, // has a Wikipedia article: well known
      wikidata: p.pageprops?.wikibase_item,
    });
  }
  return out;
}

const wikiUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
const KIND_WORD: Record<Kind, string> = { book: "novel", movie: "film", show: "TV series" };
const surnameOf = (c: string | null) => (c ? tokens(c).at(-1) ?? null : null);

/**
 * Best guesses for what a screenshot is about, best first. Empty when nothing
 * matches well enough to suggest.
 */
export async function lookupScreenshot(text: string, f: Fetch = fetch): Promise<Suggestion[]> {
  const cands = candidateLines(text);
  if (!cands.length) return [];
  const full = norm(text);
  const hint = kindHint(full);
  const searches: Promise<Found[]>[] = [];
  cands.forEach((c, i) => {
    searches.push(searchOpenLibrary(f, c), searchWikipedia(f, c));
    // "Dune film", "Severance TV series": finds the right article when the
    // screenshot says what it is.
    if (hint && i < 2) searches.push(searchWikipedia(f, `${c} ${KIND_WORD[hint]}`));
  });
  // Google Books handles a messy query well: title and author lines together.
  // (The screenshot's own lines, not the joined-up guesses.)
  const lines = cands.filter((c) => !cands.some((d) => d !== c && c.startsWith(`${d} `)));
  if (hint !== "movie" && hint !== "show") searches.push(searchGoogleBooks(f, lines.slice(0, 2).join(" ")));
  const found = (await Promise.all(searches)).flat();

  const best = new Map<string, Found & { score: number }>();
  // Every result for the same book/title, so links from each source can be combined.
  const same = new Map<string, Found[]>();
  for (const s of found) {
    // How well the title matches any line of the screenshot (earlier lines count a bit more).
    let score = 0;
    cands.forEach((c, i) => (score = Math.max(score, titleSimilarity(s.title, c) - i * 0.03)));
    // The whole title appears in the screenshot, even inside a longer line.
    const t = norm(s.title.split(/[:(]/)[0]);
    if (t.length >= 4 && ` ${full} `.includes(` ${t} `)) score = Math.max(score, 0.85) + 0.15;
    if (score < 0.5) continue;
    // The author/director's name appears in the screenshot: strong signal.
    const surname = surnameOf(s.creator);
    const creatorShown = !!surname && surname.length > 2 && full.split(" ").includes(surname);
    if (creatorShown) score += 0.35;
    // Lots of books share a title with a movie. A book needs backing up: its
    // author on screen, or the screenshot looking like a book page.
    if (s.kind === "book" && !creatorShown) score -= hint === "book" ? 0 : hint ? 0.5 : 0.4;
    if (s.year && full.includes(String(s.year))) score += 0.05;
    score += s.boost;
    if (hint && s.kind === hint) score += 0.15;
    const key = `${s.kind === "book" ? "book" : "screen"}:${norm(s.title.split(/[:(]/)[0])}`;
    same.set(key, [...(same.get(key) ?? []), s]);
    const prev = best.get(key);
    // Prefer the better score; on a tie keep the one with more details.
    if (!prev || score > prev.score + 0.01 || (Math.abs(score - prev.score) <= 0.01 && !prev.creator && s.creator)) {
      best.set(key, { ...s, score: Math.round(score * 100) / 100 });
    }
  }
  const top = [...best.entries()]
    .filter(([, s]) => s.score >= 0.9)
    .sort(([, a], [, b]) => b.score - a.score)
    .slice(0, 3);
  return Promise.all(top.map(([key, s]) => finish(s, same.get(key) ?? [], s.score, f)));
}

/**
 * A title someone typed into Books or Movies ("Dune", or a title with its
 * author): the book or film it most likely is, or null.
 */
export async function lookupTitle(title: string, kind: Kind, creator: string | null, f: Fetch = fetch): Promise<Suggestion | null> {
  const q = title.trim();
  if (!q) return null;
  const searches =
    kind === "book"
      ? [
          searchGoogleBooks(f, `intitle:${q}${creator ? ` inauthor:${creator}` : ""}`),
          searchOpenLibrary(f, q, creator),
          searchWikipedia(f, `${q} ${creator ?? ""} ${KIND_WORD.book}`.trim()),
        ]
      : [searchWikipedia(f, `${q} ${KIND_WORD[kind]}`), searchWikipedia(f, q)];
  const found = (await Promise.all(searches)).flat().filter((s) => (kind === "book" ? s.kind === "book" : s.kind !== "book"));
  const want = surnameOf(creator);
  let pick: (Found & { score: number }) | null = null;
  for (const s of found) {
    let score = titleSimilarity(s.title, q);
    if (score < 0.75) continue;
    if (want) score += surnameOf(s.creator) === want ? 0.4 : s.creator ? -0.4 : 0;
    if (s.kind === kind) score += 0.1;
    score += s.boost;
    if (!pick || score > pick.score) pick = { ...s, score };
  }
  if (!pick) return null;
  const key = norm(pick.title.split(/[:(]/)[0]);
  const all = found.filter((x) => norm(x.title.split(/[:(]/)[0]) === key);
  return finish(pick, all, Math.round(pick.score * 100) / 100, f);
}

/** Combine what each source knows about the chosen match: links, cover, author. */
async function finish(s: Found, all: Found[], score: number, f: Fetch): Promise<Suggestion> {
  // Same title by a different author is a different book: only merge when they agree.
  const agrees = (x: Found) => x === s || !x.creator || !s.creator || surnameOf(x.creator) === surnameOf(s.creator);
  const mates = [s, ...all.filter((x) => x !== s && agrees(x))];
  const links = new Map<string, string>();
  for (const x of mates) for (const l of x.links) if (!links.has(l.label)) links.set(l.label, l.url);
  const creator = s.creator ?? mates.find((x) => x.creator)?.creator ?? null;
  const year = s.year ?? mates.find((x) => x.year)?.year ?? null;
  // Books: covers from the book catalogs look better than Wikipedia's.
  let cover = (s.kind === "book" ? mates.find((x) => x.kind === "book" && x.cover)?.cover : null) ?? s.cover ?? mates.find((x) => x.cover)?.cover ?? null;

  if (!links.has("Wikipedia")) {
    // Its Wikipedia article, if it has one: checked to be the same work.
    const wp = await searchWikipedia(f, `${s.title} ${s.kind === "book" ? creator ?? "" : ""} ${KIND_WORD[s.kind]}`.trim());
    const hit = wp.find(
      (w) =>
        (s.kind === "book" ? w.kind === "book" : w.kind !== "book") &&
        titleSimilarity(w.title, s.title) >= 0.8 &&
        (!w.creator || !creator || surnameOf(w.creator) === surnameOf(creator)),
    );
    if (hit) {
      links.set("Wikipedia", hit.links[0].url);
      cover ??= hit.cover;
      if (!s.wikidata) s = { ...s, wikidata: hit.wikidata };
    }
  }
  if (s.kind !== "book") {
    // Movies and shows: the IMDb page, via the Wikipedia article's Wikidata entry.
    const qid = s.wikidata ?? mates.find((x) => x.wikidata && x.kind !== "book")?.wikidata;
    const imdb = qid ? await imdbId(f, qid) : null;
    if (imdb) links.set("IMDb", `https://www.imdb.com/title/${imdb}/`);
  }
  // One catalog page is enough for a book.
  if (links.has("Google Books")) links.delete("Open Library");
  const list = [...links].map(([label, url]) => ({ label, url }));
  list.sort((a, b) => (LINK_ORDER.indexOf(a.label) + 1 || 99) - (LINK_ORDER.indexOf(b.label) + 1 || 99));
  return {
    title: s.title.split(":")[0].trim() || s.title,
    creator,
    year,
    kind: s.kind,
    links: list,
    url: list[0]?.url ?? "",
    cover,
    score,
  };
}

/** IMDb id (tt…) stored on a Wikidata entry, if any. */
async function imdbId(f: Fetch, qid: string): Promise<string | null> {
  if (!/^Q\d+$/.test(qid)) return null;
  const url = `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${qid}&property=P345&format=json&origin=*`;
  const data = (await getJson(f, url, 4000)) as { claims?: { P345?: { mainsnak?: { datavalue?: { value?: string } } }[] } } | null;
  const id = data?.claims?.P345?.map((c) => c.mainsnak?.datavalue?.value).find((v) => v && /^tt\d+$/.test(v));
  return id ?? null;
}

/** What a book or movie is about, for the About button. */
export type About = { title: string; summary: string; cover: string | null; source: Link | null; links: Link[] };

const stripHtml = (s: string) =>
  s
    .replace(/<br\s*\/?>|<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

async function wikiSummary(f: Fetch, url: string) {
  const title = decodeURIComponent(url.split("/wiki/")[1] ?? "");
  if (!title) return null;
  const d = (await getJson(f, `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, 5000)) as {
    extract?: string;
    thumbnail?: { source?: string };
  } | null;
  return d?.extract ? { summary: d.extract, cover: d.thumbnail?.source ?? null } : null;
}

async function googleBooksSummary(f: Fetch, url: string) {
  const id = url.match(/[?&]id=([\w-]+)/)?.[1];
  if (!id) return null;
  const key = typeof process !== "undefined" ? process.env?.GOOGLE_BOOKS_API_KEY : undefined;
  const d = (await getJson(f, `https://www.googleapis.com/books/v1/volumes/${id}${key ? `?key=${key}` : ""}`, 5000)) as {
    volumeInfo?: { description?: string; imageLinks?: { thumbnail?: string } };
  } | null;
  return d?.volumeInfo?.description ? { summary: stripHtml(d.volumeInfo.description), cover: https(d.volumeInfo.imageLinks?.thumbnail) } : null;
}

async function openLibrarySummary(f: Fetch, url: string) {
  const key = url.match(/openlibrary\.org(\/works\/OL\w+)/)?.[1];
  if (!key) return null;
  const d = (await getJson(f, `https://openlibrary.org${key}.json`, 5000)) as { description?: string | { value?: string }; covers?: number[] } | null;
  const text = typeof d?.description === "string" ? d.description : d?.description?.value;
  // Open Library descriptions often end with a list of sources and links.
  const clean = text?.split(/\n-{3,}|\n\(\[source\]/)[0].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
  return clean ? { summary: clean, cover: d?.covers?.[0] ? `https://covers.openlibrary.org/b/id/${d.covers[0]}-M.jpg` : null } : null;
}

/**
 * What a book, movie or show is about: from its Google Books or Open Library
 * page (books) or Wikipedia article. Looks it up by title when it has no links.
 */
export async function aboutMedia(
  r: { title: string; notes: string; url?: string | null },
  fallbackKind: Kind | null,
  f: Fetch = fetch,
): Promise<About | null> {
  const head = splitMediaNotes(r.notes).head;
  const kind = head?.kind ?? fallbackKind ?? "book";
  let links = [...(head?.links ?? []), ...linksInNotes(r.notes)].filter((l, i, a) => !isSearchLink(l.url) && a.findIndex((x) => x.url === l.url) === i);
  let cover: string | null = null;
  if (!links.some((l) => /wikipedia\.org|books\.google|openlibrary\.org\/works/.test(l.url))) {
    const found = await lookupTitle(r.title, kind, head?.creator ?? null, f);
    if (found) {
      links = [...links, ...found.links.filter((l) => !links.some((x) => x.url === l.url))];
      cover = found.cover;
    }
  }
  const of = (re: RegExp) => links.find((l) => re.test(l.url));
  const tries: [Link | undefined, (f: Fetch, url: string) => Promise<{ summary: string; cover: string | null } | null>][] =
    kind === "book"
      ? [
          [of(/books\.google/), googleBooksSummary],
          [of(/openlibrary\.org\/works/), openLibrarySummary],
          [of(/wikipedia\.org\/wiki\//), wikiSummary],
        ]
      : [[of(/wikipedia\.org\/wiki\//), wikiSummary]];
  for (const [link, get] of tries) {
    if (!link) continue;
    const got = await get(f, link.url);
    if (got) return { title: r.title, summary: got.summary, cover: cover ?? got.cover, source: link, links };
  }
  return links.length || cover ? { title: r.title, summary: "", cover, source: null, links } : null;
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
 * book or movie anyway. No link: there's no page for it to point to.
 */
export function manualSuggestion(text: string, kind: Kind): Suggestion | null {
  const { title, creator } = kind === "book" ? splitByAuthor(text) : { title: text.trim(), creator: null };
  if (!title) return null;
  return { title, creator, year: null, kind, links: [], url: "", cover: null, score: 0 };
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
  for (const l of linksInNotes(r.notes)) if (!out.some((o) => o.url === l.url) && !isSearchLink(l.url)) out.push(l);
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

/** After the title or author changes: search links (from older matches) go; real pages stay. */
export function refreshSearchLinks(head: MediaHead, _title?: string): MediaHead { // eslint-disable-line @typescript-eslint/no-unused-vars
  return { ...head, links: head.links.filter((l) => !isSearchLink(l.url)) };
}

/**
 * A new book/movie/show: "The Strangers by Naomi Alderman" typed into a book
 * list, or a title plus the author typed in its own box → title, and notes
 * with the author (the lookup adds real links when it finds the book).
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
