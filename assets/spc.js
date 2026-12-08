/* SPC control chart & Cp/Cpk calculator — pure logic, no DOM, no network.
   X-bar/R charts for subgroups of 2..10 readings, within- and overall-sigma capability,
   and Nelson's eight run tests. Measurements are dimensions, not money, so plain numbers.
   Works as a browser global (window.SPC) and a CommonJS module. */
(function (root) {
  "use strict";

  // Control chart constants for X-bar/R charts (as tabulated in the AIAG SPC manual,
  // ASTM E2587 and Montgomery). Keyed by subgroup size n.
  var CONSTANTS = {
    2: { A2: 1.880, D3: 0, D4: 3.267, d2: 1.128 },
    3: { A2: 1.023, D3: 0, D4: 2.574, d2: 1.693 },
    4: { A2: 0.729, D3: 0, D4: 2.282, d2: 2.059 },
    5: { A2: 0.577, D3: 0, D4: 2.114, d2: 2.326 },
    6: { A2: 0.483, D3: 0, D4: 2.004, d2: 2.534 },
    7: { A2: 0.419, D3: 0.076, D4: 1.924, d2: 2.704 },
    8: { A2: 0.373, D3: 0.136, D4: 1.864, d2: 2.847 },
    9: { A2: 0.337, D3: 0.184, D4: 1.816, d2: 2.970 },
    10: { A2: 0.308, D3: 0.223, D4: 1.777, d2: 3.078 }
  };
  var MIN_N = 2, MAX_N = 10;
  var RECOMMENDED_SUBGROUPS = 25; // common guidance for an initial study; fewer = preliminary limits

  // Nelson (1984) tests. Lengths for tests 2 and 3 are editable because customer manuals differ.
  var RULES = {
    1: "Point beyond a control limit",
    2: "Run of {run} points on one side of the centre line",
    3: "{trend} points in a row steadily increasing or decreasing",
    4: "14 points in a row alternating up and down",
    5: "2 of 3 points beyond 2 sigma on the same side",
    6: "4 of 5 points beyond 1 sigma on the same side",
    7: "15 points in a row within 1 sigma of the centre line",
    8: "8 points in a row beyond 1 sigma on either side"
  };
  var ZONE_RULES = [4, 5, 6, 7, 8]; // need symmetric sigma zones: X-bar chart only

  function defaultConfig() {
    return { rules: { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true, 8: true }, run: 9, trend: 6, minCpk: 1.33, minPpk: 1.67 };
  }
  function ruleText(id, cfg) {
    return RULES[id].replace("{run}", cfg.run).replace("{trend}", cfg.trend);
  }

  // ---------- parsing ----------
  var NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  function parseNum(s) {
    var t = String(s == null ? "" : s).trim();
    if (!NUM_RE.test(t)) return null;
    var v = Number(t);
    return isFinite(v) ? v : null;
  }
  function decimalsOf(s) {
    var m = /\.(\d+)$/.exec(String(s).trim());
    return m ? m[1].length : 0;
  }

  // One subgroup per line. Cells split on tab (spreadsheet paste) or else on spaces/commas/
  // semicolons. A non-numeric first cell is the subgroup label (time, lot, date). Lines with
  // no numbers at all (headers) and lines starting with # are skipped.
  function parseSubgroups(text, n) {
    var out = { subgroups: [], errors: [], skipped: 0, decimals: 0 };
    var lines = String(text == null ? "" : text).split(/\r\n|\r|\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line.charAt(0) === "#") continue;
      var cells = (line.indexOf("\t") >= 0 ? line.split("\t") : line.split(/[\s,;]+/))
        .map(function (c) { return c.trim(); }).filter(function (c) { return c !== ""; });
      if (!cells.some(function (c) { return parseNum(c) !== null; })) { out.skipped++; continue; }
      var label = "";
      if (parseNum(cells[0]) === null) label = cells.shift();
      var values = [], bad = null;
      for (var j = 0; j < cells.length; j++) {
        var v = parseNum(cells[j]);
        if (v === null) { bad = cells[j]; break; }
        values.push(v);
        out.decimals = Math.max(out.decimals, decimalsOf(cells[j]));
      }
      if (bad !== null) { out.errors.push("line " + (i + 1) + ": \"" + bad + "\" is not a number"); continue; }
      if (values.length !== n) { out.errors.push("line " + (i + 1) + ": " + values.length + " readings, expected " + n); continue; }
      out.subgroups.push({ label: label, line: i + 1, values: values, raw: cells });
    }
    return out;
  }

  // ---------- statistics ----------
  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
  function mean(a) { return a.length ? sum(a) / a.length : NaN; }
  function range(a) { return Math.max.apply(null, a) - Math.min.apply(null, a); }
  // Sample standard deviation (n - 1), two-pass for accuracy.
  function stdev(a) {
    if (a.length < 2) return NaN;
    var m = mean(a), ss = 0;
    for (var i = 0; i < a.length; i++) ss += (a[i] - m) * (a[i] - m);
    return Math.sqrt(ss / (a.length - 1));
  }

  // X-bar and R control limits from subgroups of equal size n.
  function controlLimits(subgroups, n) {
    var c = CONSTANTS[n];
    if (!c) throw new Error("subgroup size must be " + MIN_N + ".." + MAX_N);
    var xbars = subgroups.map(function (g) { return mean(g.values); });
    var ranges = subgroups.map(function (g) { return range(g.values); });
    var xbb = mean(xbars), rbar = mean(ranges);
    return {
      xbars: xbars, ranges: ranges, xbarbar: xbb, rbar: rbar,
      x: { cl: xbb, ucl: xbb + c.A2 * rbar, lcl: xbb - c.A2 * rbar, sigma: c.A2 * rbar / 3 },
      r: { cl: rbar, ucl: c.D4 * rbar, lcl: c.D3 * rbar },
      sigmaWithin: rbar / c.d2
    };
  }

  // Capability vs spec limits; either limit may be null (one-sided spec).
  // Cp family uses within-subgroup sigma (R-bar/d2); Pp family uses overall sample sigma.
  function indices(mu, sigma, lsl, usl) {
    var ok = isFinite(sigma) && sigma > 0;
    var hasL = lsl != null, hasU = usl != null;
    var p = ok && hasL && hasU ? (usl - lsl) / (6 * sigma) : null;
    var pu = ok && hasU ? (usl - mu) / (3 * sigma) : null;
    var pl = ok && hasL ? (mu - lsl) / (3 * sigma) : null;
    var pk = pu == null ? pl : pl == null ? pu : Math.min(pu, pl);
    return { p: p, pu: pu, pl: pl, pk: pk };
  }
  function capability(values, mu, sigmaWithin, lsl, usl) {
    var sigmaOverall = stdev(values);
    var w = indices(mu, sigmaWithin, lsl, usl), o = indices(mu, sigmaOverall, lsl, usl);
    var below = 0, above = 0;
    values.forEach(function (v) { if (lsl != null && v < lsl) below++; if (usl != null && v > usl) above++; });
    return {
      mean: mu, sigmaWithin: sigmaWithin, sigmaOverall: sigmaOverall,
      cp: w.p, cpu: w.pu, cpl: w.pl, cpk: w.pk,
      pp: o.p, ppu: o.pu, ppl: o.pl, ppk: o.pk,
      belowLSL: below, aboveUSL: above, count: values.length
    };
  }

  // ---------- run tests ----------
  // Returns one array per point listing the rule ids whose pattern that point completes.
  // lim = {cl, ucl, lcl, sigma}; zone tests (4..8) run only when zones is true.
  function runTests(pts, lim, cfg, zones) {
    var hits = pts.map(function () { return []; });
    var on = cfg.rules, s = lim.sigma, cl = lim.cl;
    function mark(i, id) { if (hits[i].indexOf(id) < 0) hits[i].push(id); }
    function side(v) { return v > cl ? 1 : v < cl ? -1 : 0; }
    function zone(v) { return s > 0 ? Math.abs(v - cl) / s : 0; }
    for (var i = 0; i < pts.length; i++) {
      var v = pts[i];
      if (on[1] && (v > lim.ucl || v < lim.lcl)) mark(i, 1);
      if (on[2] && i + 1 >= cfg.run && side(v) !== 0) {
        var k = 1; while (k < cfg.run && side(pts[i - k]) === side(v)) k++;
        if (k === cfg.run) mark(i, 2);
      }
      if (on[3] && i + 1 >= cfg.trend) {
        var up = true, down = true;
        for (var t = i - cfg.trend + 2; t <= i; t++) { if (!(pts[t] > pts[t - 1])) up = false; if (!(pts[t] < pts[t - 1])) down = false; }
        if (up || down) mark(i, 3);
      }
      if (!zones || !(s > 0)) continue;
      if (on[4] && i >= 13) {
        var alt = true;
        for (var a = i - 11; a <= i && alt; a++) {
          var d1 = pts[a] - pts[a - 1], d0 = pts[a - 1] - pts[a - 2];
          if (!(d1 * d0 < 0)) alt = false;
        }
        if (alt) mark(i, 4);
      }
      // "k of m beyond z sigma, same side": the window ends on this point, which must itself qualify.
      var kOfM = function (id, k, m, z) {
        if (!on[id] || i + 1 < m || zone(v) <= z) return;
        var sd = side(v), c = 0;
        for (var w = i - m + 1; w <= i; w++) if (side(pts[w]) === sd && zone(pts[w]) > z) c++;
        if (c >= k) mark(i, id);
      };
      kOfM(5, 2, 3, 2);
      kOfM(6, 4, 5, 1);
      if (on[7] && i >= 14) {
        var inside = true;
        for (var b = i - 14; b <= i; b++) if (!(zone(pts[b]) < 1)) inside = false;
        if (inside) mark(i, 7);
      }
      if (on[8] && i >= 7) {
        var outside = true;
        for (var e = i - 7; e <= i; e++) if (!(zone(pts[e]) > 1)) outside = false;
        if (outside) mark(i, 8);
      }
    }
    return hits;
  }

  // ---------- whole analysis ----------
  function specOf(s) { return s == null || String(s).trim() === "" ? null : parseNum(s); }

  // ch = {name, unit, lsl, usl, n, data}; lsl/usl are text as typed.
  function analyze(ch, cfg) {
    cfg = cfg || defaultConfig();
    var n = Number(ch.n), res = { errors: [], warnings: [], ok: false, n: n };
    if (!CONSTANTS[n]) { res.errors.push("Subgroup size must be a whole number from " + MIN_N + " to " + MAX_N + "."); return res; }
    var lsl = specOf(ch.lsl), usl = specOf(ch.usl);
    if (String(ch.lsl == null ? "" : ch.lsl).trim() !== "" && lsl === null) res.errors.push("Lower spec limit is not a number.");
    if (String(ch.usl == null ? "" : ch.usl).trim() !== "" && usl === null) res.errors.push("Upper spec limit is not a number.");
    if (lsl !== null && usl !== null && lsl >= usl) res.errors.push("Lower spec limit must be below the upper spec limit.");
    var parsed = parseSubgroups(ch.data, n);
    res.parseErrors = parsed.errors;
    res.subgroups = parsed.subgroups;
    res.decimals = parsed.decimals;
    res.lsl = lsl; res.usl = usl;
    if (res.errors.length) return res;
    if (parsed.subgroups.length < 2) { res.errors.push("Enter at least 2 complete subgroups of " + n + " readings."); return res; }
    if (parsed.errors.length) res.warnings.push(parsed.errors.length + " line(s) skipped — see the list under the data box.");
    if (parsed.subgroups.length < RECOMMENDED_SUBGROUPS) res.warnings.push("Only " + parsed.subgroups.length + " subgroups — control limits are preliminary (" + RECOMMENDED_SUBGROUPS + " or more is the usual guidance).");
    if (lsl === null && usl === null) res.warnings.push("No spec limits entered — control charts only; capability needs at least one spec limit.");

    var lim = controlLimits(parsed.subgroups, n);
    var all = [];
    parsed.subgroups.forEach(function (g) { all.push.apply(all, g.values); });
    res.limits = lim;
    res.cap = capability(all, mean(all), lim.sigmaWithin, lsl, usl);
    if (!(lim.rbar > 0)) res.warnings.push("Every subgroup has zero range — the gauge resolution is too coarse for this characteristic; capability cannot be computed.");
    res.flags = {
      x: runTests(lim.xbars, lim.x, cfg, true),
      r: runTests(lim.ranges, { cl: lim.r.cl, ucl: lim.r.ucl, lcl: lim.r.lcl, sigma: 0 }, cfg, false)
    };
    res.signals = [];
    parsed.subgroups.forEach(function (g, i) {
      res.flags.x[i].forEach(function (id) { res.signals.push({ index: i, label: g.label, chart: "X-bar", rule: id, text: ruleText(id, cfg) }); });
      res.flags.r[i].forEach(function (id) { res.signals.push({ index: i, label: g.label, chart: "R", rule: id, text: ruleText(id, cfg) }); });
    });
    res.inControl = res.signals.length === 0;
    res.verdict = verdict(res, cfg);
    res.ok = true;
    return res;
  }

  function verdict(res, cfg) {
    var c = res.cap;
    if (!res.inControl) return { status: "ooc", text: "Not in statistical control — find and remove the assignable causes before quoting Cp/Cpk." };
    if (c.cpk == null) return { status: "none", text: "In control. Enter spec limits to judge capability." };
    var cpkOk = c.cpk >= cfg.minCpk, ppkOk = c.ppk != null && c.ppk >= cfg.minPpk;
    if (cpkOk && ppkOk) return { status: "capable", text: "In control and capable: Cpk " + fix(c.cpk, 2) + " ≥ " + cfg.minCpk + ", Ppk " + fix(c.ppk, 2) + " ≥ " + cfg.minPpk + "." };
    var short = [];
    if (!cpkOk) short.push("Cpk " + fix(c.cpk, 2) + " < " + cfg.minCpk);
    if (!ppkOk) short.push("Ppk " + fix(c.ppk, 2) + " < " + cfg.minPpk);
    return { status: "notcapable", text: "In control but below target: " + short.join("; ") + "." };
  }

  // 25 subgroups of 5 from a simulated stable process (mean 10.000, sigma 0.008); sample data and test fixture.
  var SAMPLE = [
    "9.996 10.004 9.998 9.999 10.004",
    "9.989 9.997 9.987 9.995 10.004",
    "10.002 9.997 10.009 9.997 9.990",
    "9.992 10.002 9.996 9.998 10.006",
    "9.997 10.015 10.005 9.990 10.008",
    "9.986 9.997 10.000 10.000 10.006",
    "10.012 10.004 10.011 9.999 10.003",
    "10.008 10.013 10.004 9.997 10.002",
    "10.007 10.017 9.992 9.994 9.997",
    "10.010 10.005 10.001 9.997 9.980",
    "10.011 10.006 10.006 10.006 9.984",
    "9.999 9.991 9.994 10.008 9.994",
    "10.009 10.006 9.983 9.996 9.996",
    "10.003 10.005 9.995 9.995 10.004",
    "9.999 10.001 9.996 10.006 10.011",
    "10.006 10.000 9.992 10.001 10.003",
    "9.990 10.011 10.000 9.998 10.014",
    "9.990 9.996 9.995 9.994 9.996",
    "9.999 10.008 9.999 10.006 9.998",
    "10.006 10.004 10.011 10.005 10.006",
    "10.006 10.001 9.984 10.000 9.994",
    "9.999 9.996 9.994 10.017 10.005",
    "9.996 9.988 10.013 9.995 9.997",
    "10.005 10.013 10.015 10.002 10.009",
    "10.004 10.013 10.006 10.001 10.002"
  ].join("\n");

  // ---------- formatting & export ----------
  function fix(v, d) { return v == null || !isFinite(v) ? "—" : v.toFixed(d); }

  function csvCell(v) {
    var t = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t) && !NUM_RE.test(t)) t = "'" + t; // stop spreadsheet formula injection, keep negative numbers
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function toCSV(rows) {
    return rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }

  // Subgroup table + summary as CSV, for the customer report pack.
  function reportCSV(ch, res) {
    var d = res.decimals + 1, rows = [];
    rows.push(["Characteristic", ch.name || ""], ["Unit", ch.unit || ""], ["LSL", res.lsl == null ? "" : res.lsl], ["USL", res.usl == null ? "" : res.usl], ["Subgroup size", res.n]);
    if (res.ok) {
      var L = res.limits, c = res.cap;
      rows.push(["X-double-bar", fix(L.xbarbar, d)], ["UCL X-bar", fix(L.x.ucl, d)], ["LCL X-bar", fix(L.x.lcl, d)],
        ["R-bar", fix(L.rbar, d)], ["UCL R", fix(L.r.ucl, d)], ["LCL R", fix(L.r.lcl, d)],
        ["Sigma within (R-bar/d2)", fix(c.sigmaWithin, d + 1)], ["Sigma overall", fix(c.sigmaOverall, d + 1)],
        ["Cp", fix(c.cp, 2)], ["Cpk", fix(c.cpk, 2)], ["Pp", fix(c.pp, 2)], ["Ppk", fix(c.ppk, 2)],
        ["Readings below LSL", c.belowLSL], ["Readings above USL", c.aboveUSL], ["Verdict", res.verdict.text]);
      rows.push([]);
      var head = ["#", "Label"];
      for (var j = 1; j <= res.n; j++) head.push("X" + j);
      rows.push(head.concat(["X-bar", "R", "Signals"]));
      res.subgroups.forEach(function (g, i) {
        var sig = res.flags.x[i].map(function (id) { return "X" + id; }).concat(res.flags.r[i].map(function (id) { return "R" + id; }));
        rows.push([i + 1, g.label].concat(g.raw).concat([fix(L.xbars[i], d), fix(L.ranges[i], res.decimals), sig.join(" ")]));
      });
    }
    return toCSV(rows);
  }

  var api = {
    CONSTANTS: CONSTANTS, MIN_N: MIN_N, MAX_N: MAX_N, RULES: RULES, ZONE_RULES: ZONE_RULES, RECOMMENDED_SUBGROUPS: RECOMMENDED_SUBGROUPS,
    defaultConfig: defaultConfig, ruleText: ruleText,
    parseNum: parseNum, parseSubgroups: parseSubgroups,
    mean: mean, range: range, stdev: stdev,
    controlLimits: controlLimits, capability: capability, runTests: runTests,
    analyze: analyze, SAMPLE: SAMPLE, fix: fix, toCSV: toCSV, reportCSV: reportCSV
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SPC = api;
})(typeof self !== "undefined" ? self : this);
