// Copies the web's category icons (Lucide) into the iPhone app's asset
// catalog as vector images, so a category's symbol is the very same drawing
// on both. Run after scripts/icons.py: node scripts/lucide-assets.mjs
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as Lucide from "lucide-react";

const ts = fs.readFileSync("src/lib/icons.ts", "utf8");
const table = ts.slice(ts.indexOf("export const ICONS"));
const pairs = [...table.matchAll(/^\s+(\w+): (\w+),$/gm)].map((m) => [m[1], m[2]]);
const dir = "ios/Reminders/Assets.xcassets/Icons";
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "Contents.json"), JSON.stringify({ info: { author: "xcode", version: 1 } }, null, 2));
for (const [name, comp] of pairs) {
  const Icon = Lucide[comp];
  if (!Icon) throw new Error(`No Lucide icon ${comp}`);
  // Black strokes: the app tints it (template image) with the category's color.
  const svg = renderToStaticMarkup(createElement(Icon, { size: 24, color: "#000000", strokeWidth: 2 }))
    .replace(/ class="[^"]*"/, "");
  const set = path.join(dir, `cat-${name}.imageset`);
  fs.mkdirSync(set);
  fs.writeFileSync(path.join(set, `${name}.svg`), svg);
  fs.writeFileSync(
    path.join(set, "Contents.json"),
    JSON.stringify(
      {
        images: [{ filename: `${name}.svg`, idiom: "universal" }],
        info: { author: "xcode", version: 1 },
        properties: { "preserves-vector-representation": true, "template-rendering-intent": "template" },
      },
      null,
      2,
    ),
  );
}
console.log(`${pairs.length} icons`);
