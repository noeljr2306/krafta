import test from "node:test";
import assert from "node:assert/strict";
import { formatDate, formatDateTime, formatNaira } from "./format";

test("formatNaira prints whole naira with separators", () => {
  assert.equal(formatNaira(38000), "₦38,000");
  assert.equal(formatNaira(0), "₦0");
  assert.equal(formatNaira(1250000), "₦1,250,000");
  assert.equal(formatNaira(1234.6), "₦1,235");
  assert.equal(formatNaira(-500), "-₦500");
});

test("formatNaira shows a dash for missing or invalid amounts", () => {
  assert.equal(formatNaira(null), "—");
  assert.equal(formatNaira(undefined), "—");
  assert.equal(formatNaira(Number.NaN), "—");
});

test("formatDate uses Lagos time by default", () => {
  // 23:30 UTC on 8 Jan is already 9 Jan in Lagos (UTC+1)
  const text = formatDate("2027-01-08T23:30:00Z");
  assert.match(text, /\b9\b/);
  assert.match(text, /Jan/);
  assert.match(text, /2027/);
  assert.match(text, /Sat/);
});

test("formatDate can use another time zone", () => {
  assert.match(formatDate("2027-01-08T23:30:00Z", "UTC"), /\b8\b/);
});

test("formatDateTime includes the time of day", () => {
  const text = formatDateTime("2027-01-09T11:30:00Z");
  assert.match(text, /12:30/);
  assert.match(text, /pm/i);
});

test("dates that are missing or invalid show a dash", () => {
  assert.equal(formatDate(null), "—");
  assert.equal(formatDate(""), "—");
  assert.equal(formatDate("not a date"), "—");
  assert.equal(formatDateTime(undefined), "—");
});
