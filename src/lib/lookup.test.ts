import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateLines, kindFromDescription, kindHint, linksInNotes, lookupScreenshot, manualSuggestion, matchNotes, similarity, splitByAuthor } from "./lookup";

// Fake Open Library + Wikipedia so tests don't touch the network.
function fakeFetch(
  ol: Record<string, unknown[]>,
  wiki: Record<string, unknown[]>,
  imdb: Record<string, string> = {},
  gb: Record<string, unknown[]> = {},
): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === "www.googleapis.com") {
      return Response.json({ items: gb[(url.searchParams.get("q") ?? "").toLowerCase()] ?? [] });
    }
    if (url.hostname === "www.wikidata.org") {
      const id = imdb[url.searchParams.get("entity") ?? ""];
      return Response.json({ claims: id ? { P345: [{ mainsnak: { datavalue: { value: id } } }] } : {} });
    }
    if (url.hostname === "openlibrary.org") {
      const q = (url.searchParams.get("title") ?? "").toLowerCase();
      return Response.json({ docs: ol[q] ?? [] });
    }
    const q = (url.searchParams.get("gsrsearch") ?? "").toLowerCase();
    return Response.json({ query: { pages: (wiki[q] ?? []).map((p, i) => ({ index: i + 1, ...(p as object) })) } });
  }) as typeof fetch;
}

test("candidate lines skip clock, status bar, usernames and app buttons", () => {
  const text = "9:41\n●●● 5G 87%\nbooktok_jen\nFollow\nWant to Read\nProject Hail Mary\nAndy Weir\n1,234 likes";
  assert.deepEqual(candidateLines(text).slice(0, 3), ["Project Hail Mary", "Project Hail Mary Andy Weir", "Andy Weir"]);
});

test("similarity ignores articles and punctuation", () => {
  assert.equal(similarity("The Martian", "martian"), 1);
  assert.ok(similarity("Past Lives", "past lives so good") < 0.7);
});

test("kind from Wikipedia descriptions and screenshot words", () => {
  assert.equal(kindFromDescription("2023 film by Christopher Nolan"), "movie");
  assert.equal(kindFromDescription("American science fiction horror television series"), "show");
  assert.equal(kindFromDescription("2021 novel by Andy Weir"), "book");
  assert.equal(kindFromDescription("American filmmaker (born 1974)"), null);
  assert.equal(kindHint("season 1 play download"), "show");
  assert.equal(kindHint("watch trailer"), "movie");
  assert.equal(kindHint("want to read 4 5 ratings"), "book");
});

test("a book screenshot matches the popular book, not a same-name obscure one", async () => {
  const f = fakeFetch(
    {
      "project hail mary": [
        { key: "/works/X1", title: "Project Hail Mary", author_name: ["Andy Weir"], first_publish_year: 2021, edition_count: 60 },
        { key: "/works/X2", title: "Summary of Project Hail Mary", author_name: ["Irb Media"], first_publish_year: 2021, edition_count: 1 },
      ],
    },
    {},
  );
  const [top] = await lookupScreenshot("Project Hail Mary\nAndy Weir\nWant to Read", f);
  assert.equal(top.title, "Project Hail Mary");
  assert.equal(top.creator, "Andy Weir");
  assert.equal(top.kind, "book");
});

test("a movie screenshot prefers the film when the director is named", async () => {
  const f = fakeFetch(
    { oppenheimer: [{ key: "/works/O1", title: "Oppenheimer", author_name: ["Charles Thorpe"], first_publish_year: 2006, edition_count: 3 }] },
    {
      oppenheimer: [
        { title: "Oppenheimer (film)", description: "2023 film by Christopher Nolan" },
        { title: "Joshua Oppenheimer", description: "American and British filmmaker (born 1974)" },
      ],
    },
  );
  const [top] = await lookupScreenshot("12:14\nOppenheimer\n2023 · Drama · 3h\nChristopher Nolan\nWatch trailer", f);
  assert.equal(top.title, "Oppenheimer");
  assert.equal(top.kind, "movie");
  assert.equal(top.creator, "Christopher Nolan");
  assert.equal(top.year, 2023);
});

test("nothing is suggested when matches are weak or the sites are down", async () => {
  const down = (async () => new Response("busy", { status: 429 })) as unknown as typeof fetch;
  assert.deepEqual(await lookupScreenshot("Project Hail Mary\nAndy Weir", down), []);
  const weak = fakeFetch({ "so good": [{ key: "/w/1", title: "Hurts So Good", author_name: ["L C"], edition_count: 2 }] }, {});
  assert.deepEqual(await lookupScreenshot("so good", weak), []);
});

test("a same-name book isn't suggested for a movie screenshot when Wikipedia is unavailable", async () => {
  const f = fakeFetch(
    { oppenheimer: [{ key: "/works/O1", title: "Oppenheimer", author_name: ["Charles Thorpe"], first_publish_year: 2006, edition_count: 3 }] },
    {},
  );
  assert.deepEqual(await lookupScreenshot("Oppenheimer\nChristopher Nolan", f), []);
  // ...but a book page without the author still matches
  const g = fakeFetch(
    { "project hail mary": [{ key: "/works/X1", title: "Project Hail Mary", author_name: ["Andy Weir"], first_publish_year: 2021, edition_count: 60 }] },
    {},
  );
  assert.equal((await lookupScreenshot("Project Hail Mary\nWant to Read", g))[0]?.title, "Project Hail Mary");
  assert.equal((await lookupScreenshot("Project Hail Mary", g))[0]?.title, "Project Hail Mary");
});

test("a book gets its catalog page, Wikipedia article and cover", async () => {
  const f = fakeFetch(
    { "project hail mary": [{ key: "/works/X1", title: "Project Hail Mary", author_name: ["Andy Weir"], first_publish_year: 2021, edition_count: 60, cover_i: 77 }] },
    { "project hail mary": [
      { title: "Project Hail Mary", description: "2021 novel by Andy Weir" },
      { title: "Project Hail Mary (film)", description: "2026 film by Phil Lord and Christopher Miller" },
    ] },
  );
  const [top] = await lookupScreenshot("Project Hail Mary\nAndy Weir\nWant to Read", f);
  assert.equal(top.kind, "book");
  assert.deepEqual(top.links, [
    { label: "Wikipedia", url: "https://en.wikipedia.org/wiki/Project_Hail_Mary" },
    { label: "Open Library", url: "https://openlibrary.org/works/X1" },
  ]);
  assert.equal(top.cover, "https://covers.openlibrary.org/b/id/77-M.jpg");
  const notes = matchNotes(top);
  assert.equal(notes.split("\n")[0], "Book · Andy Weir · 2021");
  assert.deepEqual(linksInNotes(notes).map((l) => l.label), ["Wikipedia", "Open Library"]);
});

test("Google Books, when it answers, is the book's page and cover", async () => {
  const f = fakeFetch(
    {},
    {},
    {},
    {
      "the seven husbands of evelyn hugo taylor jenkins reid": [
        { id: "abc123", volumeInfo: { title: "The Seven Husbands of Evelyn Hugo", authors: ["Taylor Jenkins Reid"], publishedDate: "2017-06-13", imageLinks: { thumbnail: "http://books.google.com/x.jpg" }, ratingsCount: 900 } },
      ],
    },
  );
  const [top] = await lookupScreenshot("The Seven Husbands of Evelyn Hugo\nTaylor Jenkins Reid", f);
  assert.deepEqual(top.links.map((l) => l.label), ["Google Books"]);
  assert.equal(top.url, "https://books.google.com/books?id=abc123");
  assert.equal(top.cover, "https://books.google.com/x.jpg");
  assert.equal(top.year, 2017);
});

test("a book with no page anywhere gets no link at all", async () => {
  const f = fakeFetch(
    { "the seven husbands of evelyn hugo": [{ key: "", title: "The Seven Husbands of Evelyn Hugo", author_name: ["Taylor Jenkins Reid"], edition_count: 40 }] },
    {},
  );
  const [top] = await lookupScreenshot("The Seven Husbands of Evelyn Hugo\nTaylor Jenkins Reid", f);
  assert.deepEqual(top.links, []);
});

test("title with author splits; save-anyway has no made-up link", () => {
  assert.deepEqual(splitByAuthor("The Unhaunting by Micaiah Johnson"), { title: "The Unhaunting", creator: "Micaiah Johnson" });
  assert.deepEqual(splitByAuthor("Stand by me"), { title: "Stand by me", creator: null });
  assert.deepEqual(splitByAuthor("Project Hail Mary"), { title: "Project Hail Mary", creator: null });
  const b = manualSuggestion("The Unhaunting by Micaiah Johnson", "book")!;
  assert.equal(b.url, "");
  assert.equal(matchNotes(b), "Book · Micaiah Johnson");
  assert.deepEqual(manualSuggestion("Sinners", "movie")!.links, []);
});

test("movies and shows get their IMDb page via Wikidata; no IMDb search page", async () => {
  const f = fakeFetch(
    {},
    {
      oppenheimer: [{ title: "Oppenheimer (film)", description: "2023 film by Christopher Nolan", pageprops: { wikibase_item: "Q108839994" }, thumbnail: { source: "https://upload.wikimedia.org/o.jpg" } }],
      severance: [{ title: "Severance (TV series)", description: "American television series", pageprops: { wikibase_item: "Q1" } }],
    },
    { Q108839994: "tt15398776" },
  );
  const [movie] = await lookupScreenshot("Oppenheimer\nChristopher Nolan\nWatch trailer", f);
  assert.deepEqual(movie.links.map((l) => l.label), ["IMDb", "Wikipedia"]);
  assert.equal(movie.url, "https://www.imdb.com/title/tt15398776/");
  assert.equal(movie.cover, "https://upload.wikimedia.org/o.jpg");
  assert.ok(!("wikidata" in movie));
  const [show] = await lookupScreenshot("Severance\nSeason 2\nEpisodes", f);
  assert.equal(show.kind, "show");
  assert.deepEqual(show.links.map((l) => l.label), ["Wikipedia"]);
});

test("a typed title is looked up: the film, its year and poster", async () => {
  const { lookupTitle } = await import("./lookup");
  const f = fakeFetch(
    {},
    { "dune film": [{ title: "Dune (2021 film)", description: "2021 film by Denis Villeneuve", pageprops: { wikibase_item: "Q2" }, thumbnail: { source: "https://upload.wikimedia.org/d.jpg" } }] },
    { Q2: "tt1160419" },
  );
  const m = await lookupTitle("Dune", "movie", null, f);
  assert.equal(m?.title, "Dune");
  assert.equal(m?.year, 2021);
  assert.equal(m?.cover, "https://upload.wikimedia.org/d.jpg");
  assert.deepEqual(m?.links.map((l) => l.label), ["IMDb", "Wikipedia"]);
  assert.equal(await lookupTitle("Zzqx unknown", "movie", null, f), null);
});

test("About: a film's summary comes from its Wikipedia article", async () => {
  const { aboutMedia } = await import("./lookup");
  const f = (async (input: string | URL | Request) => {
    const u = String(input);
    if (u.includes("/page/summary/Dune_(2021_film)")) return Response.json({ extract: "Paul Atreides travels to Arrakis.", thumbnail: { source: "https://upload.wikimedia.org/d.jpg" } });
    return Response.json({});
  }) as typeof fetch;
  const a = await aboutMedia({ title: "Dune", notes: "Movie · Denis Villeneuve · 2021\nWikipedia: https://en.wikipedia.org/wiki/Dune_(2021_film)" }, null, f);
  assert.equal(a?.summary, "Paul Atreides travels to Arrakis.");
  assert.equal(a?.source?.label, "Wikipedia");
  assert.equal(a?.cover, "https://upload.wikimedia.org/d.jpg");
});

test("book details split out of notes and back", async () => {
  const { bookFromTyped, joinMediaNotes, refreshSearchLinks, splitMediaNotes } = await import("./lookup");
  const notes = "Book · Will Maclean\nGoodreads: https://www.goodreads.com/search?q=x\nWikipedia: https://en.wikipedia.org/wiki/X\n\nfrom Sam";
  const { head, rest } = splitMediaNotes(notes);
  assert.equal(head?.creator, "Will Maclean");
  assert.equal(head?.links.length, 2);
  assert.equal(rest, "from Sam");
  assert.equal(joinMediaNotes(head, rest), notes);
  assert.deepEqual(splitMediaNotes("TV show · David Twohy · 2026").head, { kind: "show", creator: "David Twohy", year: 2026, links: [] });
  assert.equal(splitMediaNotes("just notes").head, null);
  // Older search links drop out when the details are edited; real pages stay.
  const fixed = refreshSearchLinks({ ...head!, creator: "Naomi Alderman" }, "The Strangers");
  assert.equal(joinMediaNotes(fixed, ""), "Book · Naomi Alderman\nWikipedia: https://en.wikipedia.org/wiki/X");
  assert.deepEqual(bookFromTyped("The Strangers by Naomi Alderman"), { title: "The Strangers", notes: "Book · Naomi Alderman" });
  assert.equal(bookFromTyped("Dune"), null);
});

test("media kind from list names; typed author or director", async () => {
  const { mediaFromTyped, mediaKindOf } = await import("./lookup");
  assert.equal(mediaKindOf({ kind: "list", name: "Books" }), "book");
  assert.equal(mediaKindOf({ kind: "list", name: "Movies" }), "movie");
  assert.equal(mediaKindOf({ kind: "list", name: "TV" }), "show");
  assert.equal(mediaKindOf({ kind: "normal", name: "Movies" }), null);
  assert.equal(mediaFromTyped("Stand by Me", "movie"), null);
  assert.deepEqual(mediaFromTyped("Sinners", "movie", "Ryan Coogler"), { title: "Sinners", notes: "Movie · Ryan Coogler" });
});

test("row links: the reminder's website first, then links in its notes", async () => {
  const { rowLinks, notesPreview } = await import("./lookup");
  const notes = "Movie · Denis Villeneuve · 2021\nIMDb: https://www.imdb.com/title/tt1160419/\nhttps://en.wikipedia.org/wiki/Dune_(2021_film)";
  assert.deepEqual(
    rowLinks({ url: "https://dunemovie.com", notes }).map((l) => l.label),
    ["Website", "IMDb", "Wikipedia"],
  );
  assert.equal(rowLinks({ url: "https://cooking.example.com/tikka", notes: "" }, "recipes")[0].label, "Recipe");
  assert.equal(notesPreview("IMDb: https://imdb.com/x\nSee with Sam"), "See with Sam");
  // Search pages saved by older matches aren't shown.
  assert.deepEqual(rowLinks({ url: null, notes: "Book\nGoodreads: https://www.goodreads.com/search?q=x" }), []);
});
