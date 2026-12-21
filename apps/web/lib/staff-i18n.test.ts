import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_LOCALE, LOCALES } from "./i18n/locales.ts";

// A language may ship a staff catalog later than its guest dictionary; until then staff-only
// screens read English per message. Every catalog that does exist must be complete.
const staffLocales = LOCALES.filter(
  (locale) => locale !== DEFAULT_LOCALE && existsSync(new URL(`./i18n/staff/${locale}.json`, import.meta.url)),
);

function catalog(locale: string): Record<string, string> {
  const url = new URL(`./i18n/staff/${locale}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8"));
}

test("the staff language choices cover the same UI messages and keep their named values", () => {
  const portuguese = catalog("pt");
  for (const locale of staffLocales) {
    const messages = catalog(locale);
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(portuguese).sort(), locale);
    for (const [source, translated] of Object.entries(messages)) {
      const parameters = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();
      assert.ok(translated.trim(), locale + ": " + source);
      assert.deepEqual(parameters(translated), parameters(source), locale + ": " + source);
    }
    for (const source of ["No customers yet", "Roles & permissions", "Today's Orders"]) {
      assert.ok(messages[source] && messages[source] !== source, locale + ": " + source);
    }
  }
});

test("every language covers every public, kiosk, sign-in and regional setup message and preserves its values", () => {
  const read = (locale: string): Record<string, string> =>
    JSON.parse(readFileSync(new URL(`./i18n/dictionaries/${locale}.json`, import.meta.url), "utf8"));
  const english = read("en");
  const parameters = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();
  for (const locale of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const messages = read(locale);
    // Extra keys are allowed: some UI strings are looked up by their English text.
    for (const [key, source] of Object.entries(english)) {
      assert.ok(messages[key]?.trim(), `${locale}: missing ${key}`);
      assert.deepEqual(parameters(messages[key]), parameters(source), `${locale}: ${key}`);
    }
  }
});

test("the picker lists twenty-one distinct languages, each with a tag, a native name and a text direction", async () => {
  const { LOCALE_LABELS, LOCALE_TAGS, localeDirection } = await import("./i18n/locales.ts");
  assert.equal(LOCALES.length, 21);
  assert.equal(new Set(LOCALES).size, 21);
  assert.equal(new Set(Object.values(LOCALE_LABELS)).size, 21);
  for (const locale of LOCALES) {
    assert.ok(LOCALE_LABELS[locale].trim(), locale);
    assert.equal(Intl.getCanonicalLocales(LOCALE_TAGS[locale]).length, 1, locale);
    assert.equal(localeDirection(locale), locale === "ar" || locale === "ur" ? "rtl" : "ltr", locale);
  }
  // Prices and times keep Western digits in every language, so staff and guests read the same figures.
  for (const locale of LOCALES) {
    const rendered = new Intl.NumberFormat(LOCALE_TAGS[locale]).format(1234.5);
    assert.match(rendered, /^[\d.,\s\u00a0\u202f']+$/, `${locale}: ${rendered}`);
  }
});

test("a substituted name is literal even if it contains another placeholder or dollar syntax", async () => {
  const { formatMessage } = await import("./i18n/message.ts");
  assert.equal(formatMessage("{name} / {count} / {name}", { name: "A$&{count}", count: 2 }),
    "A$&{count} / 2 / A$&{count}");
  assert.equal(formatMessage("Hello {name}", {}), "Hello {name}");
});

test("staff routes use the language picker for visible copy and all literal messages have translations", async () => {
  const { readdirSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const ts = (await import("typescript")).default;
  const root = new URL("../", import.meta.url);
  const base = JSON.parse(readFileSync(new URL("lib/i18n/dictionaries/en.json", root), "utf8"));
  const catalogs = staffLocales.map(catalog);
  const missing = new Set<string>();
  const untranslated: string[] = [];
  for (const dir of ["app/(dashboard)/", "components/", "hooks/"]) {
    const staffRoute = dir === "app/(dashboard)/";
    const directory = new URL(dir, root);
    for (const path of readdirSync(directory, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(path)) continue;
      const filename = fileURLToPath(new URL(path, directory));
      const text = readFileSync(filename, "utf8");
      if (!staffRoute && !text.includes("useI18n") && !text.includes("Translate")) continue;
      const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
      const inspect = (node: import("typescript").Node) => {
        if (staffRoute && ts.isJsxText(node) && /[a-z]{2}/i.test(node.text)) {
          const element = node.parent;
          const tag = ts.isJsxElement(element) ? element.openingElement.tagName.getText(source) : "";
          const linkAddress = tag === "a" && /^(?:https?:\/\/)?[\w.-]+\.[a-z]+\//i.test(node.text.trim());
          if (tag !== "code" && tag !== "kbd" && !linkAddress) {
            untranslated.push(path + ": " + node.text.trim());
          }
        }
        if (staffRoute && ts.isJsxAttribute(node) && ts.isIdentifier(node.name) &&
          ["alt", "aria-label", "placeholder", "title"].includes(node.name.text) &&
          node.initializer && ts.isStringLiteral(node.initializer)) {
          const value = node.initializer.text;
          if (/[a-z]{2}/i.test(value) && !/^https?:\/\//.test(value)) untranslated.push(path + ": " + value);
        }
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
          ["t", "translate"].includes(node.expression.text)) {
          const key = node.arguments[0];
          if (key && ts.isStringLiteralLike(key) && !Object.hasOwn(base, key.text) &&
            catalogs.some((messages) => !Object.hasOwn(messages, key.text))) {
            missing.add(key.text);
          }
        }
        ts.forEachChild(node, inspect);
      };
      inspect(source);
    }
  }
  assert.deepEqual([...missing], []);
  assert.deepEqual(untranslated, []);
});
