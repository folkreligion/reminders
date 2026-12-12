import "server-only";
import type { User } from "@/db/schema";
import { catLabel } from "./category-tree";
import { fetchPage } from "./fetch-page";
import { describeSuggestion, linkLabel, lookupTitle, matchNotes, type Kind, type Link, type Suggestion } from "./lookup";
import { looksLikeShopping, mediaRoot, SECTION_LABEL, sectionTarget, shoppingLinks, sortedNotes, type MediaSection } from "./media-capture";
import { mediaFromPage, parsePageMeta, stripSiteName, type PageMeta } from "./page-meta";
import { createFromText, listCategories } from "./reminders";

const SECTION_OF: Record<Kind, MediaSection> = { book: "book", movie: "movie", show: "show", music: "music" };

/**
 * Something shared from another app (the share sheet): a web page, or text.
 * Books, movies, shows and albums are looked up and filed in Media's
 * sections; products in Things to buy; other pages in Websites.
 */
export async function addShared(user: User, o: { url: string | null; text: string; categoryId: string | null }) {
  const cats = await listCategories(user.id);
  const where = (id: string | null) => {
    const c = cats.find((x) => x.id === id);
    return c ? catLabel(c, cats) : "Inbox";
  };
  const typed = o.text.replace(o.url ?? "", "").trim();
  if (!o.url) {
    const r = await createFromText(user, typed, { source: "share", categoryId: o.categoryId });
    return { r, where: where(r.categoryId), detail: null as string | null, links: [] as Link[] };
  }
  const url = o.url;
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {}
  const page = await fetchPage(url, 1_500_000)
    .then((html) => parsePageMeta(html, url))
    .catch(() => null);
  const meta: PageMeta = page ?? { title: "", description: "", image: null, siteName: "", type: "", price: false };

  // Sent to a list that isn't Media: it goes there, named after the page.
  const chosen = cats.find((c) => c.id === o.categoryId) ?? null;
  const root = mediaRoot(cats, o.categoryId) ?? (!chosen ? cats.find((c) => c.kind === "media" && !c.parentId) ?? null : null);
  if (chosen && !root) {
    const r = await createFromText(user, typed, {
      source: "share", categoryId: chosen.id, title: stripSiteName(meta.title, meta.siteName) || host, url, cover: meta.image,
      notes: meta.description || undefined,
    });
    return { r, where: where(r.categoryId), detail: null, links: [{ label: linkLabel(url), url }] };
  }
  const target = (s: MediaSection) => (root ? sectionTarget(cats, root.id, s) : o.categoryId);

  const media = mediaFromPage(url, meta);
  if (media?.title) {
    const found: Suggestion | null = await Promise.race([
      lookupTitle(media.title, media.kind, media.creator).catch(() => null),
      new Promise<null>((ok) => setTimeout(() => ok(null), 6000)),
    ]);
    const s: Omit<Suggestion, "score" | "url"> = found ?? { title: media.title, creator: media.creator, year: null, kind: media.kind, links: [], cover: meta.image };
    // The page you shared is one of its links (once).
    const shared = { label: linkLabel(url), url };
    const links = s.links.some((l) => l.url === url || l.label === shared.label) ? s.links : [...s.links, shared];
    const r = await createFromText(user, typed, {
      source: "share",
      categoryId: target(SECTION_OF[s.kind]),
      title: found && found.title ? found.title : media.title,
      notes: matchNotes({ ...s, creator: s.creator ?? media.creator, links }),
      cover: s.cover ?? meta.image,
      url: links[0]?.url ?? url,
      release: found?.release ?? null,
    });
    return { r, where: where(r.categoryId), detail: describeSuggestion({ ...s, creator: s.creator ?? media.creator }), links };
  }

  const title = stripSiteName(meta.title, meta.siteName) || host;
  if (meta.type === "product" || meta.type === "og:product" || meta.price || looksLikeShopping(`${meta.title}\n${meta.description}`)) {
    const links = shoppingLinks(title, url);
    const r = await createFromText(user, typed, { source: "share", categoryId: target("buy"), title, notes: sortedNotes("buy", links), cover: meta.image, url });
    return { r, where: where(r.categoryId), detail: SECTION_LABEL.buy, links };
  }
  const links = [{ label: host, url }];
  const notes = [sortedNotes("website", links), meta.description].filter(Boolean).join("\n\n");
  const r = await createFromText(user, typed, { source: "share", categoryId: target("website"), title, notes, cover: meta.image, url });
  return { r, where: where(r.categoryId), detail: SECTION_LABEL.website, links };
}
