import { test } from "node:test";
import assert from "node:assert/strict";
import { completeMedia, googleFor, linkLabel, mediaKindOf, rowLinks, searchMedia, splitMediaNotes, matchNotes } from "./lookup";
import { parsePageMeta, stripSiteName } from "./page-meta";
import { sectionOfName } from "./media-capture";

// iTunes, Wikipedia and Wikidata, faked.
function fake(o: { itunes?: Record<string, unknown[]>; wiki?: Record<string, unknown[]>; wd?: Record<string, Record<string, string>> }): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === "itunes.apple.com") {
      const key = `${url.searchParams.get("entity")}:${(url.searchParams.get("term") ?? "").toLowerCase()}`;
      return Response.json({ results: o.itunes?.[key] ?? [] });
    }
    if (url.hostname === "www.wikidata.org") {
      const claims = o.wd?.[url.searchParams.get("entity") ?? ""] ?? {};
      const p = url.searchParams.get("property")!;
      return Response.json({ claims: claims[p] ? { [p]: [{ mainsnak: { datavalue: { value: claims[p] } } }] } : {} });
    }
    if (url.hostname === "en.wikipedia.org") {
      const q = (url.searchParams.get("gsrsearch") ?? "").toLowerCase();
      return Response.json({ query: { pages: (o.wiki?.[q] ?? []).map((p, i) => ({ index: i + 1, ...(p as object) })) } });
    }
    return Response.json({});
  }) as typeof fetch;
}

const rumours = {
  wrapperType: "collection",
  collectionName: "Rumours",
  artistName: "Fleetwood Mac",
  releaseDate: "1977-02-04T08:00:00Z",
  artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/Music/x/100x100bb.jpg",
  collectionViewUrl: "https://music.apple.com/us/album/rumours/123?uo=4",
};

test("music sections and their kind", () => {
  assert.equal(mediaKindOf({ kind: "media", name: "Music to hear" }), "music");
  assert.equal(sectionOfName("Albums"), "music");
  assert.equal(linkLabel("https://open.spotify.com/album/abc"), "Spotify");
  assert.equal(linkLabel("https://music.apple.com/us/album/x/1"), "Apple Music");
});

test("searching an album: cover from iTunes, artist and year, picked best first", async () => {
  const f = fake({ itunes: { "album:rumours fleetwood mac": [rumours] } });
  const [top] = await searchMedia("Rumours", "music", "Fleetwood Mac", f);
  assert.equal(top.title, "Rumours");
  assert.equal(top.creator, "Fleetwood Mac");
  assert.equal(top.year, 1977);
  assert.equal(top.cover, "https://is1-ssl.mzstatic.com/image/thumb/Music/x/600x600bb.jpg");
  assert.deepEqual(top.links, [{ label: "Apple Music", url: "https://music.apple.com/us/album/rumours/123" }]);
});

test("a picked album gets its Spotify page from Wikidata, else a Spotify search", async () => {
  const f = fake({
    wiki: { "rumours fleetwood mac album": [{ title: "Rumours (album)", description: "1977 studio album by Fleetwood Mac", pageprops: { wikibase_item: "Q1" } }] },
    wd: { Q1: { P2205: "1bt6q2SruMsBtcerNVtpZB" } },
  });
  const done = await completeMedia({ title: "Rumours", creator: "Fleetwood Mac", year: 1977, kind: "music", cover: null, links: [] }, f);
  assert.equal(done.links.find((l) => l.label === "Spotify")?.url, "https://open.spotify.com/album/1bt6q2SruMsBtcerNVtpZB");
  assert.ok(done.links.some((l) => l.label === "Wikipedia"));
  const none = await completeMedia({ title: "Obscure Demo", creator: "Nobody", year: null, kind: "music", cover: null, links: [] }, fake({}));
  assert.equal(none.links.find((l) => l.label === "Spotify")?.url, "https://open.spotify.com/search/Obscure%20Demo%20Nobody");
  // And it reads back from notes as music.
  assert.equal(splitMediaNotes(matchNotes(done)).head?.kind, "music");
});

test("movies: posters from iTunes join the Wikipedia match", async () => {
  const f = fake({
    wiki: { "oppenheimer film": [{ title: "Oppenheimer (film)", description: "2023 film by Christopher Nolan", pageprops: { wikibase_item: "Q2" } }] },
    itunes: {
      "movie:oppenheimer": [
        { kind: "feature-movie", trackName: "Oppenheimer", artistName: "Christopher Nolan", releaseDate: "2023-07-21", artworkUrl100: "https://is1-ssl.mzstatic.com/a/100x100bb.jpg", trackViewUrl: "https://itunes.apple.com/us/movie/oppenheimer/id1?uo=4" },
      ],
    },
  });
  const res = await searchMedia("Oppenheimer", "movie", "", f);
  assert.equal(res[0].title, "Oppenheimer");
  assert.equal(res[0].creator, "Christopher Nolan");
  assert.ok(res[0].cover?.includes("600x600"));
  assert.deepEqual(res[0].links.map((l) => l.label).sort(), ["Apple TV", "Wikipedia"]);
});

test("row links: each page once, one per site", () => {
  const links = rowLinks({
    url: "https://books.google.com/books?id=1",
    notes: "Book · A · 2020\nGoogle Books: https://books.google.com/books?id=1\nGoogle Books: https://books.google.com/books?id=2\nWikipedia: https://en.wikipedia.org/wiki/X",
  });
  assert.deepEqual(links.map((l) => l.label), ["Google Books", "Wikipedia"]);
});

test("Google search for a title", () => {
  assert.equal(googleFor("Dune", "Frank Herbert", "book"), "https://www.google.com/search?q=%22Dune%22%20Frank%20Herbert%20book");
});

test("reading a shared page's preview tags", () => {
  const html = `<html><head><title>Ignored</title>
    <meta property="og:title" content="Project Hail Mary by Andy Weir | Goodreads">
    <meta property="og:image" content="/cover.jpg"><meta property="og:type" content="books.book">
    <meta name="description" content="A lone astronaut &amp; a mission"></head></html>`;
  const m = parsePageMeta(html, "https://www.goodreads.com/book/show/1");
  assert.equal(m.title, "Project Hail Mary by Andy Weir | Goodreads");
  assert.equal(m.image, "https://www.goodreads.com/cover.jpg");
  assert.equal(m.type, "books.book");
  assert.equal(m.description, "A lone astronaut & a mission");
  assert.equal(stripSiteName(m.title, "Goodreads"), "Project Hail Mary by Andy Weir");
  assert.equal(stripSiteName("Dune (novel) - Wikipedia"), "Dune (novel)");
});

test("shared links: which pages are books, movies, shows and albums", async () => {
  const { mediaFromPage } = await import("./page-meta");
  const meta = (title: string, extra: Partial<{ description: string; type: string }> = {}) => ({ title, description: "", image: null, siteName: "", type: "", price: false, ...extra });
  assert.deepEqual(mediaFromPage("https://www.imdb.com/title/tt15239678/", meta("Dune: Part Two (2024) ⭐ 8.5 | Action, Adventure")), { kind: "movie", title: "Dune: Part Two", creator: null });
  assert.deepEqual(mediaFromPage("https://m.imdb.com/title/tt11280740/", meta("Severance (TV Series 2022– ) ⭐ 8.7 | Drama")), { kind: "show", title: "Severance", creator: null });
  assert.deepEqual(mediaFromPage("https://www.goodreads.com/book/show/54493401", meta("Project Hail Mary by Andy Weir | Goodreads")), { kind: "book", title: "Project Hail Mary", creator: "Andy Weir" });
  assert.deepEqual(mediaFromPage("https://open.spotify.com/album/1bt6", meta("Rumours", { description: "Fleetwood Mac · Album · 1977 · 11 songs" })), { kind: "music", title: "Rumours", creator: "Fleetwood Mac" });
  assert.deepEqual(mediaFromPage("https://en.wikipedia.org/wiki/Dune_(novel)", meta("Dune (novel) - Wikipedia")), { kind: "book", title: "Dune", creator: null });
  assert.equal(mediaFromPage("https://www.nytimes.com/2026/01/01/a.html", meta("A news story")), null);
});

test("a movie not out yet: its release day, at the all-day time", async () => {
  const { upcomingDay } = await import("./release");
  const u = { timezone: "America/New_York", allDayTime: "09:00" };
  const now = new Date("2026-12-12T15:00:00Z");
  assert.equal(upcomingDay("2026-12-18", u, now)?.toISOString(), "2026-12-18T14:00:00.000Z");
  assert.equal(upcomingDay("2026-12-12", u, now), null);
  assert.equal(upcomingDay("2025-03-01", u, now), null);
});

test("a picked upcoming movie gets its release day from Wikidata", async () => {
  const thisYear = new Date().getUTCFullYear();
  const f = ((input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === "www.wikidata.org" && url.searchParams.get("property") === "P577")
      return Promise.resolve(Response.json({ claims: { P577: [
        { mainsnak: { datavalue: { value: { time: `+${thisYear + 1}-05-01T00:00:00Z`, precision: 11 } } } },
        { mainsnak: { datavalue: { value: { time: `+${thisYear + 1}-04-24T00:00:00Z`, precision: 11 } } } },
      ] } }));
    if (url.hostname === "en.wikipedia.org")
      return Promise.resolve(Response.json({ query: { pages: [{ index: 1, title: "Future Film (film)", description: `${thisYear + 1} film by Someone`, pageprops: { wikibase_item: "Q9" } }] } }));
    return Promise.resolve(Response.json({}));
  }) as typeof fetch;
  const done = await completeMedia({ title: "Future Film", creator: "Someone", year: thisYear + 1, kind: "movie", cover: null, links: [] }, f);
  assert.equal(done.release, `${thisYear + 1}-04-24`);
});

import { isRestaurants } from "./restaurants";
import { homeLayout } from "./home";

test("restaurant sections are told apart from other places", () => {
  const c = (name: string) => ({ id: name, name, parentId: "p" });
  for (const n of ["Restaurants", "Places to eat", "Coffee shops", "Bars", "Brunch spots", "Cafés"]) assert.equal(isRestaurants(c(n)), true, n);
  for (const n of ["Parks", "Museums", "Shops", "Hikes", "Beaches"]) assert.equal(isRestaurants(c(n)), false, n);
});

test("home sections take their categories out of Categories", () => {
  const cats = [
    { id: "a", parentId: null, position: 0, kind: "normal" as const },
    { id: "house", parentId: null, position: 1, kind: "normal" as const },
    { id: "kitchen", parentId: "house", position: 0, kind: "normal" as const },
    { id: "media", parentId: null, position: 2, kind: "media" as const },
    { id: "recipes", parentId: null, position: 3, kind: "recipes" as const },
  ];
  const def = homeLayout(cats, {});
  assert.deepEqual(def.collections.map((c) => c.id), ["media", "recipes"]);
  assert.deepEqual(def.plain.map((c) => c.id), ["a", "house"]);
  const mine = homeLayout(cats, { homeCollections: ["recipes", "a"], homeGroups: [{ id: "g1", name: "House", ids: ["kitchen", "gone"] }] });
  assert.deepEqual(mine.collections.map((c) => c.id), ["recipes", "a"]);
  assert.deepEqual(mine.groups[0].items.map((c) => c.id), ["kitchen"]);
  assert.deepEqual(mine.plain.map((c) => c.id), []);
});
