// Copies the text-recognition engine (tesseract.js) and its English data into
// public/ocr so the app serves them itself instead of loading them from a CDN.
// Runs after npm install and before builds; the files aren't committed.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const out = new URL("../public/ocr/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));
copyFileSync(join(pkgDir("tesseract.js"), "dist/worker.min.js"), join(out, "worker.min.js"));
const core = pkgDir("tesseract.js-core");
for (const f of readdirSync(core)) if (/^tesseract-core.*lstm\.wasm\.js$/.test(f)) copyFileSync(join(core, f), join(out, f));
// "best_int": the accurate model, ~3 MB, cached by the browser after first use.
copyFileSync(join(pkgDir("@tesseract.js-data/eng"), "4.0.0_best_int/eng.traineddata.gz"), join(out, "eng.traineddata.gz"));
console.log("copied OCR files to public/ocr");
