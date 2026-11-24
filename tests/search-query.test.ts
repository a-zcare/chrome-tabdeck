import test from "node:test";
import assert from "node:assert/strict";
import { parseSearchQuery, removeSearchFilter } from "../src/search-query";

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
  const profileQuery = 'профиль:"Моя работа" github';
  assert.equal(parseSearchQuery(profileQuery).profile, 'Моя работа');
  assert.equal(removeSearchFilter(profileQuery, 'profile'), 'github');
  const tagQuery = 'тег:"на потом" linux';
  assert.equal(parseSearchQuery(tagQuery).tag, 'на потом');
  assert.equal(removeSearchFilter(tagQuery, 'tag'), 'linux');
  assert.equal(removeSearchFilter('profile:"Моя работа" tag:"на потом" github', 'profile'), 'tag:"на потом" github');
  assert.equal(removeSearchFilter('notes:"план на год" tag:devops linux', 'source', 'notes'), 'tag:devops linux');
});
