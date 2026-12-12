import { splitByAuthor, type Kind } from "./lookup";

/**
 * What a shared web page is: its title, picture, description and type, read
 * from the tags sites put in for link previews (Open Graph and friends).
 */
export type PageMeta = {
  title: string;
  description: string;
  image: string | null;
  siteName: string;
  /** og:type, e.g. "video.movie", "books.book", "music.album", "product". */
  type: string;
  price: boolean;
};

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, " ")
    .trim();

export function parsePageMeta(html: string, pageUrl: string): PageMeta {
  const head = html.slice(0, 400_000);
  const metas = new Map<string, string>();
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const val = tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1];
    if (key && val !== undefined && !metas.has(key)) metas.set(key, decode(val));
  }
  const get = (...keys: string[]) => keys.map((k) => metas.get(k)).find((v) => v) ?? "";
  const titleTag = decode(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  let image: string | null = get("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src") || null;
  if (image) {
    try {
      image = new URL(image, pageUrl).toString().replace(/^http:\/\//, "https://");
    } catch {
      image = null;
    }
  }
  return {
    title: get("og:title", "twitter:title") || titleTag,
    description: get("og:description", "twitter:description", "description"),
    image,
    siteName: get("og:site_name"),
    type: get("og:type").toLowerCase(),
    price: !!get("product:price:amount", "og:price:amount", "price"),
  };
}

/** "Something | Site Name" / "Something - Wikipedia" → "Something". */
export function stripSiteName(title: string, siteName = "") {
  let t = title.trim();
  const parts = t.split(/\s+[|–—]\s+|\s+-\s+(?=[^-]+$)/);
  if (parts.length > 1) {
    const last = parts.at(-1)!.toLowerCase();
    if (!siteName || last.includes(siteName.toLowerCase()) || siteName.toLowerCase().includes(last) || parts.at(-1)!.split(" ").length <= 4)
      t = parts.slice(0, -1).join(" | ");
  }
  return t.trim();
}

/** A shared page that is a book, movie, show or album, from its address and preview tags. */
export function mediaFromPage(url: string, m: PageMeta): { kind: Kind; title: string; creator: string | null } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
  const path = u.pathname;
  const raw = m.title;
  const year = /\s*\((?:TV (?:Mini )?Series )?\d{4}[^)]*\)/i;
  const by = (t: string) => {
    const s = splitByAuthor(t.replace(/\s+on Apple (Music|Books)$/i, ""));
    return { title: s.title, creator: s.creator };
  };
  if (host.endsWith("imdb.com") && /^\/title\/tt\d+/.test(path)) {
    const kind: Kind = /TV (Mini )?Series|tv_show/i.test(raw + m.type) ? "show" : "movie";
    return { kind, title: raw.replace(/\s*⭐.*$/, "").split(year)[0].replace(/\s*-\s*IMDb$/, "").trim(), creator: null };
  }
  if (host.endsWith("goodreads.com") && path.startsWith("/book/show")) return { kind: "book", ...by(stripSiteName(raw, "Goodreads")) };
  if (host.endsWith("openlibrary.org") && /^\/(works|books)\//.test(path)) return { kind: "book", ...by(stripSiteName(raw, "Open Library")) };
  if (host === "thestorygraph.com" || host === "app.thestorygraph.com") return { kind: "book", ...by(stripSiteName(raw, "StoryGraph")) };
  if ((host === "books.google.com" || (host === "play.google.com" && path.includes("/books"))) && raw) return { kind: "book", ...by(stripSiteName(raw, "Google")) };
  if (host === "books.apple.com") return { kind: "book", ...by(stripSiteName(raw)) };
  if (host.endsWith("letterboxd.com") && path.startsWith("/film/")) return { kind: "movie", title: stripSiteName(raw, "Letterboxd").split(year)[0].trim(), creator: null };
  if (host.endsWith("rottentomatoes.com") && /^\/(m|tv)\//.test(path))
    return { kind: path.startsWith("/tv/") ? "show" : "movie", title: stripSiteName(raw, "Rotten Tomatoes").split(year)[0].trim(), creator: null };
  if (host.endsWith("themoviedb.org") && /^\/(movie|tv)\//.test(path))
    return { kind: path.startsWith("/tv/") ? "show" : "movie", title: stripSiteName(raw, "TMDB").split(year)[0].trim(), creator: null };
  if (host === "open.spotify.com" && /^\/(album|artist)\//.test(path)) {
    // "Fleetwood Mac · Album · 1977 · 11 songs"
    const artist = path.startsWith("/album/") ? m.description.split(" · ")[0]?.trim() || null : null;
    return { kind: "music", title: stripSiteName(raw, "Spotify"), creator: artist };
  }
  if (host === "music.apple.com" && /\/(album|artist)\//.test(path)) return { kind: "music", ...by(stripSiteName(raw, "Apple Music")) };
  if (host.endsWith("wikipedia.org") && path.startsWith("/wiki/")) {
    const t = stripSiteName(raw, "Wikipedia");
    const what = t.match(/\(([^)]*)\)\s*$/)?.[1] ?? "";
    const kind: Kind | null = /novel|book|memoir/i.test(what)
      ? "book"
      : /TV series|miniseries/i.test(what)
        ? "show"
        : /film|movie/i.test(what)
          ? "movie"
          : /album|band|EP\b/i.test(what)
            ? "music"
            : null;
    return kind ? { kind, title: t.replace(/\s*\([^)]*\)\s*$/, ""), creator: null } : null;
  }
  // Any other site that says what it is.
  const byType: Record<string, Kind> = { "books.book": "book", book: "book", "video.movie": "movie", "video.tv_show": "show", "music.album": "music" };
  const kind = byType[m.type];
  if (kind && raw) return { kind, ...(kind === "book" ? by(stripSiteName(raw, m.siteName)) : { title: stripSiteName(raw, m.siteName), creator: null }) };
  return null;
}

