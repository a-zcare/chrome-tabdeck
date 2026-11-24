import test from "node:test";
import assert from "node:assert/strict";
import { parseSearchQuery } from "../src/search-query";

test("search scopes and local schedule phrases are parsed without a service", () => {
  assert.deepEqual(
    parseSearchQuery('заметки: интервью "план на год"').sources,
    ["notes"],
  );
  const quoted = parseSearchQuery('заметки: интервью "план на год"');
  assert.equal(quoted.terms?.notes?.trim(), "интервью");
  assert.equal(quoted.text, "план на год");
  assert.equal(parseSearchQuery("закладки: docker").sources[0], "bookmarks");
  const mixed = parseSearchQuery("заметки: интервью закладки: docker");
  assert.deepEqual(mixed.sources, ["notes", "bookmarks"]);
  assert.equal(mixed.terms?.notes, "интервью");
  assert.equal(mixed.terms?.bookmarks, "docker");
  assert.equal(parseSearchQuery("календарь: завтра").range, "tomorrow");
  assert.equal(parseSearchQuery("Что у меня завтра?").range, "tomorrow");
  assert.equal(
    parseSearchQuery('profile:"Work Profile" github').profile,
    "Work Profile",
  );
  assert.equal(parseSearchQuery("тег:devops linux").tag, "devops");
  assert.equal(parseSearchQuery("тег:devops linux").text, "linux");
  assert.equal(parseSearchQuery("> новая заметка").command, true);
});
