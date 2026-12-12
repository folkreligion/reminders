import { z } from "zod";
import { handler, HttpError, requireUser } from "@/lib/auth";
import { fetchPage } from "@/lib/fetch-page";
import { parseRecipe, stepTitle } from "@/lib/recipe";
import { createFromText, getReminder, listReminders, toDTO, updateReminder } from "@/lib/reminders";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ url: z.string().url().max(2000).optional() });

/**
 * Read the recipe at the reminder's link and break it down: each ingredient
 * and each step becomes an item under the recipe; its picture becomes the cover.
 */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  const r = await getReminder(u.id, id);
  if (!r) throw new HttpError(404, "Not found");
  const body = Body.safeParse(await req.json().catch(() => ({})));
  const url = (body.success && body.data.url) || r.url;
  if (!url) throw new HttpError(400, "Add the recipe's link first");
  const html = await fetchPage(url).catch((e: Error) => {
    throw new HttpError(422, `Couldn’t open that page (${e.message})`);
  });
  const recipe = parseRecipe(html);
  if (!recipe) throw new HttpError(422, "No recipe found on that page. Some sites hide it from apps; type the ingredients in the notes instead.");

  // Start fresh: items from an earlier import go, anything you added stays.
  const old = (await listReminders(u.id)).filter((x) => x.parentId === id);
  const have = new Set(old.map((x) => x.title));
  const titles = [...recipe.ingredients, ...recipe.steps.map((s, i) => stepTitle(i, s))].filter((t) => !have.has(t));
  for (const t of titles) await createFromText(u, "", { title: t, categoryId: r.categoryId, parentId: id, source: "recipe" });

  const facts = [recipe.servings && `Serves ${recipe.servings.replace(/^serves\s*/i, "")}`, recipe.minutes && `${recipe.minutes} min`]
    .filter(Boolean)
    .join(" · ");
  const updated = await updateReminder(u, id, {
    url,
    // Just the link was typed: name it after the recipe.
    ...(recipe.name && (/^\s*(https?:\/\/|www\.)/.test(r.title) || r.title.trim() === url) ? { title: recipe.name } : {}),
    ...(recipe.image && !r.cover ? { cover: recipe.image } : {}),
    ...(facts && !r.notes.includes(facts) ? { notes: r.notes ? `${facts}\n\n${r.notes}` : facts } : {}),
  });
  const all = await listReminders(u.id);
  return Response.json({
    reminder: updated ? toDTO(updated.reminder, []) : null,
    steps: all.filter((x) => x.parentId === id).map((x) => toDTO(x, [])),
    ingredients: recipe.ingredients.length,
    stepCount: recipe.steps.length,
  });
});
