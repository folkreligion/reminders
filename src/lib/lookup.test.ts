import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateLines, kindFromDescription, kindHint, lookupScreenshot, similarity } from "./lookup";

// Fake Open Library + Wikipedia so tests don't touch the network.
function fakeFetch(ol: Record<string, unknown[]>, wiki: Record<string, unknown[]>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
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
