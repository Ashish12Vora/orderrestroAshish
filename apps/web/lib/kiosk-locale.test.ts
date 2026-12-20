import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_LOCALE, LOCALES, localeForCountry, localeTagFor } from "./i18n/locales.ts";

test("a kiosk opens in the language of the branch country", () => {
  assert.equal(localeForCountry("BR"), "pt");
  assert.equal(localeForCountry("es"), "es");
  assert.equal(localeForCountry("DE"), "de");
});

test("the United States, and anything unknown, open in English", () => {
  assert.equal(localeForCountry("US"), "en");
  assert.equal(localeForCountry("ZZ"), DEFAULT_LOCALE);
  assert.equal(localeForCountry(undefined), DEFAULT_LOCALE);
  assert.equal(localeForCountry(null), DEFAULT_LOCALE);
});

test("every mapped language has a dictionary", () => {
  for (const code of ["CN", "IN", "ES", "BR", "RU", "JP", "AE", "SA"]) {
    assert.ok((LOCALES as readonly string[]).includes(localeForCountry(code)));
  }
});

test("US English formats dollars as $, other English keeps the UK tag", () => {
  assert.equal(localeTagFor("en", "US"), "en-US");
  assert.equal(localeTagFor("en", "IN"), "en-GB");
  assert.equal(localeTagFor("es", "US"), "es-ES");
});
