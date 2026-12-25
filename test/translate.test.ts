import assert from "node:assert/strict";
import test from "node:test";
import { languageRule } from "../shared/languages.js";
import { createTranslator } from "../shared/translate.js";
import { RU } from "../web/ru.js";

test("the interface translator changes known strings only", () => {
  const t = createTranslator(RU);
  assert.equal(t("Calendar"), "Календарь");
  assert.equal(t(" suggestion"), " suggestion", "an unknown string stays");
  assert.equal(t("  Calendar "), "  Календарь ", "spaces around a text stay");
  assert.equal(t("1. Questions"), "1. Вопросы");
  assert.equal(t("Day 24"), "День 24");
  for (const own of ["Day one: a bot that builds the catalogue", "From a private catalogue to a picker any app can embed", "Published my first app", "Мой пост"]) assert.equal(t(own), own);
  assert.equal(t("9:14:05 PM Done."), "9:14:05 PM Готово.", "a log line keeps its time");
  assert.equal(t("21:14:05 Done.\n21:14:06 3 new suggestion(s)."), "21:14:05 Готово.\n21:14:06 Новых тем: 3.");
  assert.equal(t("Failed: Cancelled."), "Ошибка: Отменено.", "a value inside a message is translated too");
  assert.equal(t("Short, Article"), "Короткое, Статья");
  assert.equal(t("Short, sharp and mine"), "Short, sharp and mine");
  assert.equal(t("12 posts"), "Постов: 12");
  assert.equal(t("$& {0}"), "$& {0}");
});

test("Russian strings use only the values their English has", () => {
  const holes = (s: string) => new Set(s.match(/\{\d+\}/g) ?? []);
  for (const [en, ru] of Object.entries(RU)) for (const hole of holes(ru)) assert.ok(holes(en).has(hole), `${hole} in "${ru}"`);
});

test("the working language covers notes for the developer, not published texts", () => {
  assert.equal(languageRule(), "");
  assert.equal(languageRule("en"), "");
  assert.match(languageRule("ru"), /natural Russian what the developer reads/);
  assert.match(languageRule("ru"), /Write in English what gets published/);
});
