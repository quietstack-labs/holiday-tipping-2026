// Unit tests for site/tipping.js. Run: node --test tests/
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require(path.join(__dirname, "..", "site", "tipping.js"));
const build = require(path.join(__dirname, "..", "build.js"));

const row = (o) => T.normRow(Object.assign({ count: 1, freq: "w", tenure: "r", visits: 1 }, o));

test("catalog covers the required recipients with unique ids", () => {
  const ids = T.CATALOG.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ["mail", "pkg", "nanny", "sitter", "clean", "hair", "dog", "teacher", "daycare", "door", "super", "trash", "lawn", "trainer"]) {
    assert.ok(T.byId(id), id);
  }
  for (const c of T.CATALOG) {
    assert.ok(c.lo <= c.hi, c.id);
    assert.ok(["fixed", "pay"].includes(c.basis), c.id);
    if (c.basis === "pay") assert.ok(c.payLabel && ["week", "visit"].includes(c.unit), c.id);
  }
});

test("USPS: range capped at $20, never more, and notes say no cash", () => {
  for (const tenure of ["n", "r", "l"]) for (const freq of ["w", "b", "m", "o"]) {
    const s = T.suggest(row({ id: "mail", tenure, freq }));
    assert.ok(s.hi <= 20 && s.lo <= 20 && s.lo >= 5, JSON.stringify(s));
  }
  assert.equal(T.suggest(row({ id: "mail", tenure: "l" })).capped, true);
  // A planned override above $20 is clamped too
  assert.equal(T.computeRow(row({ id: "mail", planned: 50 })).plannedEach, 20);
  const m = T.byId("mail");
  assert.match(m.note, /\$20 or less/);
  assert.match(m.note, /must not accept cash/);
  assert.match(m.note, /Visa\/Amex/);
});

test("teacher note mentions district gift policies", () => {
  assert.match(T.byId("teacher").note, /district/i);
  assert.match(T.byId("teacher").note, /cap/);
});

test("fixed ranges scale with frequency and tenure, rounded to $5", () => {
  assert.deepEqual(pickLH(T.suggest(row({ id: "door" }))), [25, 100]);
  assert.deepEqual(pickLH(T.suggest(row({ id: "door", freq: "o" }))), [15, 50]); // 12.5 -> 15 (round half up), 50
  assert.deepEqual(pickLH(T.suggest(row({ id: "door", tenure: "l" }))), [30, 125]); // 31.25 -> 30, 125
  assert.deepEqual(pickLH(T.suggest(row({ id: "daycare" }))), [25, 70]);
  for (const c of T.CATALOG.filter((x) => x.basis === "fixed")) {
    const s = T.suggest(row({ id: c.id, freq: "o", tenure: "n" }));
    assert.equal(s.lo % 5, 0); assert.equal(s.hi % 5, 0); assert.ok(s.lo >= 5);
  }
});

test("house cleaner: up to one week's pay when weekly, one visit otherwise", () => {
  assert.deepEqual(pickLH(T.suggest(row({ id: "clean", pay: 150 }))), [75, 150]);
  assert.deepEqual(pickLH(T.suggest(row({ id: "clean", pay: 100, visits: 2 }))), [100, 200]);
  assert.deepEqual(pickLH(T.suggest(row({ id: "clean", pay: 140, freq: "b", visits: 3 }))), [70, 140]);
});

test("nanny: one week's pay plus a small gift", () => {
  const s = T.suggest(row({ id: "nanny", pay: 200, visits: 5 }));
  assert.deepEqual(pickLH(s), [1010, 1030].map((x) => Math.round(x / 5) * 5));
  assert.ok(s.lo >= 1000 && s.hi > s.lo);
});

test("pay-based rows without pay need input and add nothing to totals", () => {
  const s = T.suggest(row({ id: "dog" }));
  assert.equal(s.needsPay, true); assert.equal(s.lo, null);
  const t = T.computeTotals([row({ id: "dog" }), row({ id: "mail" })]);
  assert.equal(t.missingPay, 1);
  assert.equal(t.lo, 10); assert.equal(t.hi, 20); assert.equal(t.planned, 15);
});

test("totals add per-person amounts times people and honor planned overrides", () => {
  const rows = [row({ id: "trash", count: 3 }), row({ id: "teacher", count: 2, planned: 30 }), row({ id: "clean", pay: 120 })];
  const t = T.computeTotals(rows);
  assert.equal(t.people, 6);
  assert.equal(t.lo, 10 * 3 + 10 * 2 + 60);
  assert.equal(t.hi, 30 * 3 + 25 * 2 + 120);
  assert.equal(t.planned, 20 * 3 + 30 * 2 + 90);
  assert.deepEqual(T.computeTotals([]), { rows: [], lo: 0, hi: 0, planned: 0, people: 0, missingPay: 0 });
});

test("normRow clamps and sanitizes input", () => {
  const r = T.normRow({ id: "door", count: 999, freq: "zzz", tenure: null, pay: -5, visits: 50, planned: "abc", label: "  A\u0007B " + "x".repeat(80) });
  assert.equal(r.count, 20); assert.equal(r.freq, "w"); assert.equal(r.tenure, "r");
  assert.equal(r.pay, 0); assert.equal(r.visits, 7); assert.equal(r.planned, 0);
  assert.equal(r.label.length, 40); assert.ok(!/\u0007/.test(r.label));
  assert.equal(T.normRow({ id: "nope" }), null);
});

test("URL state round-trips, including unicode labels", () => {
  const rows = [row({ id: "nanny", pay: 180.5, visits: 5, tenure: "l", label: "Zoë 🎁" }), row({ id: "trash", count: 2, freq: "o", planned: 15 }), row({ id: "other", label: "Piano teacher, \"Mr. K\"" })];
  const tok = T.encodeState(rows);
  assert.match(tok, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(T.decodeState(tok), rows);
  assert.deepEqual(T.decodeState("#s=" + tok), rows);
  assert.deepEqual(T.decodeState(T.encodeState([])), []);
});

test("decodeState rejects garbage and drops unknown recipients", () => {
  for (const bad of ["", "!!!", "e30", "abc", null, undefined]) assert.equal(T.decodeState(bad), null, String(bad));
  const tok = Buffer.from(JSON.stringify({ v: 1, r: [["evil", 1], ["mail", 2, "w", "r", 0, 1, null, ""]] })).toString("base64url");
  const r = T.decodeState(tok);
  assert.equal(r.length, 1); assert.equal(r[0].id, "mail"); assert.equal(r[0].count, 2);
});

test("CSV output: header, rows, totals, escaping and formula guard", () => {
  const rows = [row({ id: "door", count: 2, label: "Sam, night shift" }), row({ id: "other", label: "=HYPERLINK(\"x\")", planned: 40 }), row({ id: "dog" })];
  const csv = T.toCSV(rows);
  const lines = csv.trimEnd().split("\r\n");
  assert.ok(csv.endsWith("\r\n"));
  assert.equal(lines[0], "Recipient,Name or note,People,How often,Years of service,Suggested low (each),Suggested high (each),Planned (each),Planned total,Typical form");
  assert.equal(lines.length, 5);
  assert.equal(lines[1], 'Building doorman or concierge,"Sam, night shift",2,Weekly or more,1-4 years,25,100,65,130,Cash in a card');
  assert.match(lines[2], /^Someone else,"'=HYPERLINK\(""x""\)",1,/);
  assert.match(lines[3], /^Dog walker,,1,Weekly or more,1-4 years,,,0,0,/);
  assert.equal(lines[4], "Total,,4,,,60,250,,170,");
  assert.equal(T.csvCell("-5"), "'-5");
  assert.equal(T.csvCell(5), "5");
});

test("index.html guide table is generated from the catalog and up to date", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "site", "index.html"), "utf8");
  assert.equal(build.render(html), html, "run: node build.js");
  for (const c of T.CATALOG.filter((x) => x.id !== "other")) assert.ok(html.includes(c.label.replace(/&/g, "&amp;")), c.label);
});

test("index.html has SEO essentials and funnel links", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "site", "index.html"), "utf8");
  assert.match(html, /<title>[^<]*Holiday Tipping Guide 2026[^<]*<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/quietstack-labs\.github\.io\/holiday-tipping-2026\/">/);
  assert.match(html, /property="og:title"/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.deepEqual(ld.map((x) => x["@type"]), ["WebApplication", "FAQPage"]);
  assert.ok(ld[1].mainEntity.length >= 5 && ld[1].mainEntity.length <= 6);
  assert.ok(html.includes("https://playmaster72.gumroad.com/l/holiday-planner-2026?offer_code=CYBER40"));
  assert.ok(html.includes("https://quietstack-labs.github.io/secret-santa-kit-2026/"));
  assert.ok(html.includes("https://playmaster72.gumroad.com/l/planner-2027"));
  assert.ok(!/google-analytics|gtag\(|googletagmanager|facebook\.net|plausible/i.test(html));
});

function pickLH(s) { return [s.lo, s.hi]; }
