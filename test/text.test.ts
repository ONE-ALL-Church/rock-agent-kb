import assert from "node:assert/strict";
import { test } from "node:test";
import { expand, stem, tokenize } from "../src/core/text.ts";

const terms = (text: string) => tokenize(text).map((token) => token.term);

test("the ways people write check-in are one word", () => {
  for (const text of ["check-in", "checkin", "Check In", "checking in", "checked in"]) assert.deepEqual(terms(text), ["checkin"], text);
});

test("identifiers match whole and in parts", () => {
  assert.deepEqual(terms("PersonAlias"), [stem("personalias"), "person", "alias"]);
  assert.deepEqual(terms("RegistrationRegistrant.PersonAliasId").includes("registrationregistrant"), true);
  assert.ok(terms("SMSActionService").includes("sms"));
});

test("different Rock ideas keep different stems", () => {
  assert.notEqual(stem("communication"), stem("community"));
  assert.notEqual(stem("personalization"), stem("person"));
  assert.equal(stem("schedules"), stem("scheduling"));
  assert.equal(stem("schedule"), stem("scheduled"));
  assert.equal(stem("stopped"), stem("stop"));
  assert.equal(stem("families"), stem("family"));
  assert.equal(stem("printing"), stem("print"));
  assert.equal(stem("speed"), "speed");
});

test("versions stay whole and stop words disappear", () => {
  assert.deepEqual(terms("What changed in v19.2 for my kiosks?"), [stem("changed"), "19.2", "kiosk"]);
});

test("everyday words lead to Rock words", () => {
  assert.ok(expand(stem("kids")).includes("child"));
  assert.ok(expand(stem("donations")).includes(stem("giving")));
});
