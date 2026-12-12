import { handler, HttpError, requireUser } from "@/lib/auth";
import { searchMedia, type Kind } from "@/lib/lookup";

export const dynamic = "force-dynamic";

const KINDS: Kind[] = ["book", "movie", "show", "music"];

/** Matches for a typed title, to pick the right one: GET ?q=Dune&kind=book&creator=Herbert */
export const GET = handler(async (req: Request) => {
  await requireUser();
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim().slice(0, 200);
  const kind = sp.get("kind") as Kind;
  if (!q || !KINDS.includes(kind)) throw new HttpError(400, "Type a title to look for");
  const results = await searchMedia(q, kind, sp.get("creator")?.trim().slice(0, 200) || null);
  return Response.json({ results });
});
