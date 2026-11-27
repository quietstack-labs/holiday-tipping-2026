/* Holiday tipping calculator logic - QuietStack Labs. Runs fully in the browser (and in Node for tests).
 * No network, no storage, no tracking.
 *
 * Ranges are rounded from commonly published holiday etiquette guidance. They are guidelines, not rules.
 *
 * API (window.HolidayTips / module.exports):
 *   CATALOG, FREQ, TENURE
 *   newRow(id)                 -> row with defaults
 *   suggest(row)               -> {lo, hi, needsPay, capped} per person (USD, whole dollars)
 *   computeRow(row)            -> suggest() + count totals + planned
 *   computeTotals(rows)        -> {rows:[computed], lo, hi, planned, people}
 *   encodeState(rows) / decodeState(token)
 *   toCSV(rows)                -> CSV text (RFC 4180, formula-injection safe)
 *   guideTableHTML()           -> static HTML table of every guideline (used by build.js)
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.HolidayTips = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var MAX_ROWS = 40, MAX_COUNT = 20, MAX_PAY = 10000, MAX_LABEL = 40;

  // basis "fixed": lo/hi are dollars per person.
  // basis "pay":   lo/hi are multiples of a pay unit. unit "week" = cost per visit x visits per week
  //                (when the service is weekly or more), otherwise the cost of one visit.
  //                giftLo/giftHi are added on top (e.g. a small gift from the kids).
  // cap: hard maximum per person (USPS rule).
  var CATALOG = [
    { id: "mail", label: "USPS mail carrier", basis: "fixed", lo: 10, hi: 20, cap: 20,
      form: "Gift worth $20 or less. No cash or cash-like gift cards.",
      guide: "A gift worth up to $20",
      note: "USPS employees may accept a gift worth $20 or less per occasion, but must not accept cash or cash equivalents such as checks or Visa/Amex-type gift cards. Snacks, a mug or a store-specific gift card of $20 or less are fine." },
    { id: "pkg", label: "Package delivery driver (UPS, FedEx, Amazon)", basis: "fixed", lo: 10, hi: 25,
      form: "Small gift, or cash if allowed",
      guide: "$10-$25 or a small gift",
      note: "Each company sets its own gift policy, and some discourage cash. A basket of snacks and drinks by the door is a common, policy-friendly alternative." },
    { id: "nanny", label: "Nanny (regular)", basis: "pay", unit: "week", lo: 1, hi: 1, giftLo: 10, giftHi: 30, payLabel: "Pay per day",
      form: "Cash or check, plus a small gift",
      guide: "One week's pay plus a small gift (often from the kids)",
      note: "Long-serving, full-time nannies sometimes receive more. A handmade card or small gift from the children is a nice addition." },
    { id: "sitter", label: "Babysitter", basis: "pay", unit: "visit", lo: 1, hi: 1, giftLo: 0, giftHi: 20, payLabel: "Pay per evening",
      form: "Cash or check, or a gift",
      guide: "One evening's pay, plus an optional small gift",
      note: "For a sitter you use only now and then, a small gift or card is plenty." },
    { id: "clean", label: "House cleaner", basis: "pay", unit: "week", lo: 0.5, hi: 1, payLabel: "Cost per visit",
      form: "Cash or check",
      guide: "Up to one week's pay (or the cost of one visit)",
      note: "If a cleaning company sends different people, ask how tips reach the crew." },
    { id: "hair", label: "Hairstylist or barber", basis: "pay", unit: "visit", lo: 0.5, hi: 1, payLabel: "Cost per service",
      form: "Cash, check or a gift",
      guide: "Up to the cost of one service",
      note: "If you see them only a couple of times a year, a normal tip at your December visit is enough." },
    { id: "dog", label: "Dog walker", basis: "pay", unit: "week", lo: 0.5, hi: 1, payLabel: "Cost per walk",
      form: "Cash or check",
      guide: "Up to one week's pay",
      note: "Pet sitters you use only for trips: a small gift or a card is fine." },
    { id: "groom", label: "Pet groomer", basis: "pay", unit: "visit", lo: 0.5, hi: 1, payLabel: "Cost per grooming",
      form: "Cash or a gift",
      guide: "Up to the cost of one session",
      note: "" },
    { id: "trainer", label: "Personal trainer", basis: "pay", unit: "visit", lo: 0.5, hi: 1, payLabel: "Cost per session",
      form: "Cash or a gift (check gym policy)",
      guide: "Up to the cost of one session",
      note: "Some gyms do not let staff trainers accept cash; a gift works instead." },
    { id: "lawn", label: "Lawn care or snow removal", basis: "pay", unit: "visit", lo: 0.5, hi: 1, payLabel: "Cost per visit",
      form: "Cash or check",
      guide: "Up to the cost of one visit (per crew)",
      note: "Tip the crew you see regularly; for a large company, ask whether tips reach the workers." },
    { id: "pool", label: "Pool cleaner", basis: "pay", unit: "visit", lo: 0.5, hi: 1, payLabel: "Cost per visit",
      form: "Cash or check",
      guide: "Up to the cost of one visit",
      note: "" },
    { id: "teacher", label: "Teacher", basis: "fixed", lo: 10, hi: 25,
      form: "Gift or gift card (not cash); group gifts are common",
      guide: "A gift around $10-$25, or chip in for a class gift",
      note: "Public school districts often have gift policies that cap the value of gifts to teachers (and some ban cash or gift cards). Check your school or district policy first. A heartfelt note from the student is always welcome." },
    { id: "daycare", label: "Daycare staff", basis: "fixed", lo: 25, hi: 70,
      form: "Cash, gift card or gift (check center policy)",
      guide: "$25-$70 per caregiver, often with a small gift from the child",
      note: "Some centers have gift policies or collect a pooled gift. Ask the director." },
    { id: "door", label: "Building doorman or concierge", basis: "fixed", lo: 25, hi: 100,
      form: "Cash in a card",
      guide: "$25-$100 each, depending on how much they help you",
      note: "Customs vary a lot by city and building. Ask a neighbor what is typical." },
    { id: "super", label: "Building superintendent", basis: "fixed", lo: 50, hi: 100,
      form: "Cash in a card",
      guide: "$50-$100, more if they help often",
      note: "Customs vary a lot by city and building." },
    { id: "trash", label: "Trash and recycling collectors", basis: "fixed", lo: 10, hi: 30,
      form: "Cash or a gift (check local rules)",
      guide: "$10-$30 each",
      note: "Some cities and private haulers do not allow workers to accept cash or gifts. Check your city or hauler's rules first." },
    { id: "paper", label: "Newspaper carrier", basis: "fixed", lo: 10, hi: 30,
      form: "Cash or check",
      guide: "$10-$30",
      note: "" },
    { id: "aide", label: "Home health aide or caregiver", basis: "fixed", lo: 20, hi: 50,
      form: "Gift (agencies often prohibit cash)",
      guide: "A thoughtful gift; cash only if their agency allows it",
      note: "Many home care agencies bar staff from accepting cash. Ask the agency what is allowed." },
    { id: "other", label: "Someone else", basis: "fixed", lo: 10, hi: 50,
      form: "Your choice",
      guide: "Your call",
      note: "Set the planned amount yourself." }
  ];
  var BY_ID = {};
  CATALOG.forEach(function (c) { BY_ID[c.id] = c; });

  // Frequency: how often you see them. For fixed ranges it scales the suggestion; for pay-based
  // services it decides whether the unit is one week of service or one visit.
  var FREQ = [
    { id: "w", label: "Weekly or more", factor: 1 },
    { id: "b", label: "Every 2 weeks", factor: 0.85 },
    { id: "m", label: "Monthly", factor: 0.7 },
    { id: "o", label: "Occasionally", factor: 0.5 }
  ];
  // Years of service: a gentle adjustment (our convention, not an etiquette rule).
  var TENURE = [
    { id: "n", label: "New this year", factor: 0.75 },
    { id: "r", label: "1-4 years", factor: 1 },
    { id: "l", label: "5+ years", factor: 1.25 }
  ];
  function pick(list, id, dflt) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return pick(list, dflt);
  }

  function num(v, min, max, dflt) {
    var n = typeof v === "number" ? v : parseFloat(v);
    if (!isFinite(n)) return dflt;
    return Math.min(max, Math.max(min, n));
  }
  function round5(x) { return Math.max(5, Math.round(x / 5) * 5); }
  function cleanLabel(s) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_LABEL); }

  function normRow(r) {
    var c = BY_ID[r && r.id];
    if (!c) return null;
    return {
      id: c.id,
      label: cleanLabel(r.label),
      count: Math.round(num(r.count, 1, MAX_COUNT, 1)),
      freq: pick(FREQ, r.freq, "w").id,
      tenure: pick(TENURE, r.tenure, "r").id,
      pay: Math.round(num(r.pay, 0, MAX_PAY, 0) * 100) / 100,
      visits: Math.round(num(r.visits, 1, 7, 1)),
      planned: r.planned == null || r.planned === "" ? null : Math.round(num(r.planned, 0, MAX_PAY, 0))
    };
  }

  function newRow(id) {
    var c = BY_ID[id];
    if (!c) throw new Error("Unknown recipient: " + id);
    return normRow({ id: id, count: 1, freq: c.id === "sitter" || c.id === "hair" ? "m" : "w", tenure: "r", visits: c.id === "nanny" ? 5 : c.id === "dog" ? 5 : 1 });
  }

  function suggest(row) {
    var r = normRow(row);
    if (!r) throw new Error("Unknown recipient");
    var c = BY_ID[r.id];
    var f = pick(FREQ, r.freq).factor, t = pick(TENURE, r.tenure).factor;
    var lo, hi;
    if (c.basis === "pay") {
      if (!(r.pay > 0)) return { lo: null, hi: null, needsPay: true, capped: false };
      var unit = c.unit === "week" && r.freq === "w" ? r.pay * r.visits : r.pay;
      lo = unit * c.lo * t + (c.giftLo || 0);
      hi = unit * c.hi * t + (c.giftHi || 0);
    } else {
      lo = c.lo * f * t;
      hi = c.hi * f * t;
    }
    lo = round5(lo); hi = round5(hi);
    if (hi < lo) hi = lo;
    var capped = false;
    if (c.cap != null) {
      if (hi > c.cap) { hi = c.cap; capped = true; }
      if (lo > c.cap) lo = c.cap;
    }
    return { lo: lo, hi: hi, needsPay: false, capped: capped };
  }

  function computeRow(row) {
    var r = normRow(row), s = suggest(r), c = BY_ID[r.id];
    var mid = s.needsPay ? 0 : round5((s.lo + s.hi) / 2);
    if (c.cap != null) mid = Math.min(mid, c.cap);
    var per = r.planned != null ? r.planned : mid;
    if (c.cap != null) per = Math.min(per, c.cap);
    return {
      row: r, item: c, lo: s.lo, hi: s.hi, needsPay: s.needsPay, capped: s.capped,
      totalLo: s.needsPay ? 0 : s.lo * r.count, totalHi: s.needsPay ? 0 : s.hi * r.count,
      plannedEach: per, plannedTotal: per * r.count
    };
  }

  function computeTotals(rows) {
    var out = { rows: [], lo: 0, hi: 0, planned: 0, people: 0, missingPay: 0 };
    (rows || []).forEach(function (row) {
      var c = computeRow(row);
      out.rows.push(c);
      out.lo += c.totalLo; out.hi += c.totalHi; out.planned += c.plannedTotal; out.people += c.row.count;
      if (c.needsPay) out.missingPay++;
    });
    return out;
  }

  // ---- URL state: base64url(JSON) of compact rows, stored after "#s=" (never sent to the server)
  function b64e(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64d(tok) {
    var s = String(tok).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  function encodeState(rows) {
    var compact = (rows || []).slice(0, MAX_ROWS).map(normRow).filter(Boolean).map(function (r) {
      return [r.id, r.count, r.freq, r.tenure, r.pay, r.visits, r.planned, r.label];
    });
    return b64e(JSON.stringify({ v: 1, r: compact }));
  }
  function decodeState(token) {
    try {
      var t = String(token || "").replace(/^#?s=/, "");
      if (!t || t.length > 20000) return null;
      var o = JSON.parse(b64d(t));
      if (!o || o.v !== 1 || !Array.isArray(o.r)) return null;
      return o.r.slice(0, MAX_ROWS).map(function (a) {
        if (!Array.isArray(a)) return null;
        return normRow({ id: a[0], count: a[1], freq: a[2], tenure: a[3], pay: a[4], visits: a[5], planned: a[6], label: a[7] });
      }).filter(Boolean);
    } catch (e) { return null; }
  }

  // ---- CSV
  function csvCell(v) {
    var s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // spreadsheet formula-injection guard
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(rows) {
    var t = computeTotals(rows);
    var lines = [["Recipient", "Name or note", "People", "How often", "Years of service", "Suggested low (each)", "Suggested high (each)", "Planned (each)", "Planned total", "Typical form"]];
    t.rows.forEach(function (c) {
      lines.push([c.item.label, c.row.label, c.row.count, pick(FREQ, c.row.freq).label, pick(TENURE, c.row.tenure).label,
        c.needsPay ? "" : c.lo, c.needsPay ? "" : c.hi, c.plannedEach, c.plannedTotal, c.item.form]);
    });
    lines.push(["Total", "", t.people, "", "", t.lo, t.hi, "", t.planned, ""]);
    return lines.map(function (l) { return l.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }

  // ---- static guide table (crawlable copy, injected into index.html by build.js)
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function guideTableHTML() {
    var rows = CATALOG.filter(function (c) { return c.id !== "other"; }).map(function (c) {
      return "<tr><th scope=\"row\">" + esc(c.label) + "</th><td>" + esc(c.guide) + "</td><td>" + esc(c.form) + "</td><td>" + esc(c.note) + "</td></tr>";
    });
    return "<table class=\"guide\"><thead><tr><th scope=\"col\">Who</th><th scope=\"col\">Typical holiday tip or gift</th><th scope=\"col\">Form</th><th scope=\"col\">Good to know</th></tr></thead><tbody>\n" +
      rows.join("\n") + "\n</tbody></table>";
  }

  return {
    CATALOG: CATALOG, FREQ: FREQ, TENURE: TENURE, MAX_ROWS: MAX_ROWS, byId: function (id) { return BY_ID[id] || null; },
    newRow: newRow, normRow: normRow, suggest: suggest, computeRow: computeRow, computeTotals: computeTotals,
    encodeState: encodeState, decodeState: decodeState, toCSV: toCSV, csvCell: csvCell, guideTableHTML: guideTableHTML
  };
});
