// Builds the Spanish the web app shares with the iPhone app.
//
// The iPhone's string catalog is the one place a shared phrase is translated.
// This copies its Spanish into src/words/shared.es.json, so a button reads the
// same on both. Words only the web uses live in src/words/web, one file for each part.
//
//   node scripts/words.mjs          writes the file
//   node scripts/words.mjs --check  fails when the file is stale, or when the
//                                   code shows a phrase that has no Spanish
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const catalog = JSON.parse(readFileSync(join(root, "../ios/VelaniGroom/Resources/Localizable.xcstrings"), "utf8"));

/** One language's wording of a phrase: a sentence, or one sentence for each plural form. */
const wording = (localization) => {
  const plural = localization?.variations?.plural;
  if (plural) return Object.fromEntries(Object.entries(plural).map(([form, unit]) => [form, unit.stringUnit.value]));
  return localization?.stringUnit?.value;
};

const shared = {};
// English is the key itself, except where a phrase changes with a count.
const counted = {};
for (const [key, entry] of Object.entries(catalog.strings).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
  if (entry.shouldTranslate === false) continue;
  const spanish = wording(entry.localizations?.es);
  if (spanish) shared[key] = spanish;
  const english = wording(entry.localizations?.en);
  if (english && typeof english !== "string") counted[key] = english;
}
const files = [
  ["src/words/shared.es.json", JSON.stringify(shared, null, 2) + "\n"],
  ["src/words/shared.en.json", JSON.stringify(counted, null, 2) + "\n"],
];

if (!process.argv.includes("--check")) {
  for (const [name, text] of files) writeFileSync(join(root, name), text);
  console.log(`${Object.keys(shared).length} shared phrases written.`);
  process.exit(0);
}

const problems = [];
for (const [name, text] of files) {
  if (readFileSync(join(root, name), "utf8") !== text) problems.push(`${name} is stale. Run: npm run words`);
}

const web = {};
for (const name of readdirSync(join(root, "src/words/web"))) {
  for (const [key, value] of Object.entries(JSON.parse(readFileSync(join(root, "src/words/web", name), "utf8")))) {
    if (key in web) problems.push(`"${key}" is in two files of src/words/web.`);
    web[key] = value;
  }
}
for (const key of Object.keys(web)) {
  if (key in shared) problems.push(`"${key}" is in both files. The iPhone's catalog decides it; remove it from src/words/web.`);
}

// Every phrase passed to t("…") needs Spanish in one of the two files.
const used = new Set();
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) used.add(JSON.parse(`"${match[1]}"`));
    }
  }
};
walk(join(root, "src"));
for (const key of [...used].sort()) {
  if (!(key in shared) && !(key in web)) problems.push(`No Spanish for: ${key}`);
}
const unused = Object.keys(web).filter((key) => !used.has(key));
for (const key of unused) problems.push(`src/words/web has a phrase the code no longer shows: ${key}`);

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${used.size} phrases in the code, all with Spanish.`);
