"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../assets/spc.js");

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const LIM = { cl: 0, ucl: 3, lcl: -3, sigma: 1 };
const only = (rule, extra) => Object.assign(S.defaultConfig(), { rules: { [rule]: true } }, extra);
const hitAt = (hits, rule) => hits.map((h, i) => (h.includes(rule) ? i : -1)).filter((i) => i >= 0);

test("constants: A2 = 3 / (d2 * sqrt(n)) to table precision", () => {
  for (let n = S.MIN_N; n <= S.MAX_N; n++) {
    const c = S.CONSTANTS[n];
    near(c.A2, 3 / (c.d2 * Math.sqrt(n)), 0.002);
    assert.ok(c.D4 > 1 && c.D3 >= 0 && c.D3 < 1);
  }
});

test("parsing: labels, separators, headers, bad lines", () => {
  const p = S.parseSubgroups("Time\tX1\tX2\n08:00\t10.01\t10.03\n10.02, 10.00\n# comment\n9.99 10.0 10.1\nA 10 x\n\n", 2);
  assert.equal(p.subgroups.length, 2);
  assert.deepEqual(p.subgroups[0], { label: "08:00", line: 2, values: [10.01, 10.03], raw: ["10.01", "10.03"] });
  assert.deepEqual(p.subgroups[1].values, [10.02, 10.0]);
  assert.equal(p.skipped, 1);
  assert.equal(p.decimals, 2);
  assert.deepEqual(p.errors, ["line 5: 3 readings, expected 2", 'line 6: "x" is not a number']);
  assert.equal(S.parseNum("1e3"), null);
  assert.equal(S.parseNum("-.5"), -0.5);
  assert.equal(S.parseNum(""), null);
});

test("X-bar/R limits and Cp/Cpk/Pp/Ppk on a hand-worked example", () => {
  const groups = [[10, 12], [11, 13], [9, 11]].map((values) => ({ values }));
  const L = S.controlLimits(groups, 2);
  assert.deepEqual(L.xbars, [11, 12, 10]);
  assert.deepEqual(L.ranges, [2, 2, 2]);
  near(L.xbarbar, 11); near(L.rbar, 2);
  near(L.x.ucl, 14.76); near(L.x.lcl, 7.24);
  near(L.r.ucl, 6.534); near(L.r.lcl, 0);
  near(L.sigmaWithin, 2 / 1.128);

  const all = [10, 12, 11, 13, 9, 11];
  const c = S.capability(all, 11, L.sigmaWithin, 5, 17);
  near(c.sigmaOverall, Math.sqrt(2));
  near(c.cp, 12 / (6 * (2 / 1.128)));
  near(c.cpk, c.cp);
  near(c.pp, 12 / (6 * Math.sqrt(2)));
  near(c.ppk, c.pp);
  assert.equal(c.belowLSL + c.aboveUSL, 0);

  // off-centre: Cpk follows the nearer limit, Cp does not move
  const off = S.capability(all, 11, L.sigmaWithin, 8, 17);
  near(off.cpk, 3 / (3 * (2 / 1.128)));
  near(off.cp, 9 / (6 * (2 / 1.128)));
  assert.equal(off.cpl < off.cpu, true);
});

test("one-sided specs give Cpu/Cpl only; zero sigma gives no indices", () => {
  const upper = S.capability([1, 2, 3, 4], 2.5, 1, null, 5.5);
  assert.equal(upper.cp, null);
  near(upper.cpk, 1);
  assert.equal(upper.cpl, null);
  const flat = S.capability([2, 2, 2], 2, 0, 1, 3);
  assert.equal(flat.cpk, null);
  assert.equal(flat.ppk, null);
  const out = S.capability([0.5, 2, 3.5], 2, 1, 1, 3);
  assert.equal(out.belowLSL, 1);
  assert.equal(out.aboveUSL, 1);
});

test("rule 1: beyond limits, but not on them", () => {
  const h = S.runTests([0, 3, 3.01, -3.2, 0], LIM, only(1), true);
  assert.deepEqual(hitAt(h, 1), [2, 3]);
});

test("rule 2: run length is configurable and a point on the centre line breaks it", () => {
  const pts = [1, 1, 1, 1, 1, 1, 1, 0, 1, 1];
  assert.deepEqual(hitAt(S.runTests(pts, LIM, only(2, { run: 7 }), true), 2), [6]);
  assert.deepEqual(hitAt(S.runTests(pts, LIM, only(2, { run: 9 }), true), 2), []);
  assert.deepEqual(hitAt(S.runTests(Array(9).fill(-0.5), LIM, only(2), true), 2), [8]);
});

test("rule 3: trend of N points; ties break it", () => {
  assert.deepEqual(hitAt(S.runTests([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6], LIM, only(3), true), 3), [5, 6]);
  assert.deepEqual(hitAt(S.runTests([0.6, 0.5, 0.4, 0.4, 0.2, 0.1, 0], LIM, only(3), true), 3), []);
  assert.deepEqual(hitAt(S.runTests([3, 2, 1, 0, -1, -2], LIM, only(3), true), 3), [5]);
});

test("rule 4: 14 points alternating", () => {
  const alt = Array.from({ length: 14 }, (_, i) => (i % 2 ? 0.5 : -0.5));
  assert.deepEqual(hitAt(S.runTests(alt, LIM, only(4), true), 4), [13]);
  assert.deepEqual(hitAt(S.runTests(alt.slice(0, 13), LIM, only(4), true), 4), []);
});

test("rules 5 and 6: k of m beyond a zone on the same side", () => {
  assert.deepEqual(hitAt(S.runTests([0, 2.5, 0, 2.2], LIM, only(5), true), 5), [3]);
  assert.deepEqual(hitAt(S.runTests([0, 2.5, -2.2], LIM, only(5), true), 5), []); // opposite sides
  assert.deepEqual(hitAt(S.runTests([1.5, 1.2, 0, 1.1, 1.3], LIM, only(6), true), 6), [4]);
  assert.deepEqual(hitAt(S.runTests([1.5, 1.2, 0, 1.1, 0.2], LIM, only(6), true), 6), []);
});

test("rules 7 and 8: stratification and mixture", () => {
  const hug = Array.from({ length: 15 }, (_, i) => (i % 3) * 0.2 - 0.2);
  assert.deepEqual(hitAt(S.runTests(hug, LIM, only(7), true), 7), [14]);
  const mix = [1.5, -1.5, 1.2, -1.2, 1.4, -1.6, 1.1, -1.3];
  assert.deepEqual(hitAt(S.runTests(mix, LIM, only(8), true), 8), [7]);
});

test("zone rules are skipped when zones are off (R chart)", () => {
  const mix = [1.5, -1.5, 1.2, -1.2, 1.4, -1.6, 1.1, -1.3];
  assert.deepEqual(hitAt(S.runTests(mix, LIM, only(8), false), 8), []);
});

test("analyze: validation errors", () => {
  assert.match(S.analyze({ n: 12, data: "" }).errors[0], /2 to 10/);
  assert.match(S.analyze({ n: 2, lsl: "5", usl: "4", data: "1 2\n3 4" }).errors[0], /below/);
  assert.match(S.analyze({ n: 2, lsl: "abc", data: "1 2\n3 4" }).errors[0], /Lower spec/);
  assert.match(S.analyze({ n: 2, data: "1 2" }).errors[0], /at least 2/);
});

test("analyze: stable process is capable; a shifted subgroup is flagged", () => {
  const ch = { name: "Bore", unit: "mm", lsl: "9.95", usl: "10.05", n: 5, data: S.SAMPLE };
  const ok = S.analyze(ch);
  assert.equal(ok.ok, true);
  assert.equal(ok.subgroups.length, 25);
  assert.equal(ok.inControl, true, JSON.stringify(ok.signals));
  assert.equal(ok.verdict.status, "capable");
  assert.ok(ok.cap.cpk > 1.67 && ok.cap.ppk > 1.67);
  assert.deepEqual(ok.warnings, []);
  // within sigma estimate should be close to the simulated 0.008
  assert.ok(Math.abs(ok.cap.sigmaWithin - 0.008) < 0.002);

  const bad = S.analyze(Object.assign({}, ch, { data: S.SAMPLE + "\n10.028 10.031 10.025 10.030 10.029" }));
  assert.equal(bad.inControl, false);
  assert.equal(bad.verdict.status, "ooc");
  assert.ok(bad.signals.some((s) => s.index === 25 && s.chart === "X-bar" && s.rule === 1));

  const csv = S.reportCSV(ch, bad);
  assert.match(csv, /^Characteristic,Bore\r\n/);
  assert.match(csv, /\r\n26,,10\.028,10\.031,10\.025,10\.030,10\.029,10\.0286,0\.006,X1 X5\r\n$/);
});

test("analyze: in control but below target when the tolerance is tight", () => {
  const r = S.analyze({ n: 5, lsl: "9.98", usl: "10.02", data: S.SAMPLE });
  assert.equal(r.inControl, true);
  assert.equal(r.verdict.status, "notcapable");
  assert.match(r.verdict.text, /Cpk 0\.\d\d < 1\.33/);
  const few = S.analyze({ n: 5, data: S.SAMPLE.split("\n").slice(0, 10).join("\n") });
  assert.equal(few.verdict.status, "none");
  assert.equal(few.warnings.length, 2);
});

test("csv: formula injection guarded, negatives kept", () => {
  assert.equal(S.toCSV([["=SUM(A1)", "-0.5", 'a"b']]), "'=SUM(A1),-0.5,\"a\"\"b\"\r\n");
});
