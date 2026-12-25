import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSocial, replacePiece, socialLength, socialPieces, tooLong } from "../shared/social.js";

test("lengths follow each platform's own counting", () => {
  assert.equal(socialLength("threads", "Привет 👋"), 8);
  assert.equal(socialLength("x", "Привет"), 6, "Cyrillic counts as one");
  assert.equal(socialLength("x", "👋"), 2);
  assert.equal(socialLength("x", "See https://example.com/a/very/long/path/that/goes/on"), 4 + 23);
});

test("stored texts keep their shape whatever comes in", () => {
  const empty = normalizeSocial(undefined);
  assert.deepEqual(empty.ru, { threads: { single: "", chain: [] }, x: { single: "", chain: [] }, telegram: "", instagram: { caption: "", slides: [] } });
  const some = normalizeSocial({ ru: { threads: { single: 5, chain: ["a", " ", "b"] } }, xx: {} });
  assert.deepEqual(Object.keys(some), ["ru", "en"]);
  assert.deepEqual(some.ru.threads, { single: "", chain: ["a", "b"] });
});

test("a text that doesn't fit is found and replaced by its ID", () => {
  const texts = normalizeSocial({ en: { x: { single: "a".repeat(281), chain: ["a", "b".repeat(281)] }, threads: { single: "a".repeat(500) } } });
  assert.deepEqual(tooLong(texts).map((p) => p.id), ["en.x.single", "en.x.chain.1"]);
  for (const p of tooLong(texts)) assert.equal(replacePiece(texts, p.id, "short"), true);
  assert.deepEqual(texts.en.x, { single: "short", chain: ["a", "short"] });
  for (const id of ["en.x.chain.9", "fr.telegram", "en.instagram.slides", "__proto__.x"]) assert.equal(replacePiece(texts, id, "no"), false);
  for (const p of socialPieces(texts)) assert.equal(replacePiece(texts, p.id, p.id), true);
  assert.ok(socialPieces(texts).every((p) => p.id === p.text));
});
