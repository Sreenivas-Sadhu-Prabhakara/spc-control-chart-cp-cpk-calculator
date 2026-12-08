/* SPC control chart & Cp/Cpk calculator — browser UI. Data in localStorage; nothing leaves
   the browser. All user text is set via textContent. Logic lives in spc.js. */
(function () {
  "use strict";
  var S = window.SPC;
  var KEY = "omsme-spc-v1";
  var SVG = "http://www.w3.org/2000/svg";
  var $ = function (id) { return document.getElementById(id); };

  // ---------- state ----------
  var seq = 0;
  function makeId() { return Date.now().toString(36) + "-" + (seq++).toString(36) + Math.random().toString(36).slice(2, 6); }
  function newChar() { return { id: makeId(), name: "", unit: "mm", lsl: "", usl: "", n: 5, data: "" }; }
  function str(v, max) { return v == null ? "" : String(v).slice(0, max); }
  function clampInt(v, lo, hi, dflt) { v = Math.round(Number(v)); return isFinite(v) && v >= lo && v <= hi ? v : dflt; }
  function posNum(v, dflt) { v = Number(v); return isFinite(v) && v >= 0 ? v : dflt; }

  // Coerce anything (stored state or a restored backup file) into a valid shape.
  function cleanChar(c) {
    c = c || {};
    return { id: str(c.id, 40) || makeId(), name: str(c.name, 80), unit: str(c.unit, 12), lsl: str(c.lsl, 30), usl: str(c.usl, 30),
      n: clampInt(c.n, S.MIN_N, S.MAX_N, 5), data: str(c.data, 500000) };
  }
  function cleanSettings(s) {
    var d = S.defaultConfig();
    s = s || {};
    var rules = {};
    for (var i = 1; i <= 8; i++) rules[i] = s.rules && typeof s.rules[i] === "boolean" ? s.rules[i] : true;
    return { rules: rules, run: clampInt(s.run, 5, 15, d.run), trend: clampInt(s.trend, 5, 10, d.trend), minCpk: posNum(s.minCpk, d.minCpk), minPpk: posNum(s.minPpk, d.minPpk) };
  }
  function clean(s) {
    var chars = (s && Array.isArray(s.chars) ? s.chars : []).map(cleanChar);
    if (!chars.length) chars.push(newChar());
    var cur = s && chars.some(function (c) { return c.id === s.current; }) ? s.current : chars[0].id;
    return { settings: cleanSettings(s && s.settings), chars: chars, current: cur };
  }
  function load() {
    try { return clean(JSON.parse(localStorage.getItem(KEY) || "null")); }
    catch (e) { return clean(null); } // corrupt or blocked storage: start empty
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { window.alert("Could not save to this browser's storage (" + e.name + "). Download a backup now."); }
  }
  var state = load();
  function current() { return state.chars.filter(function (c) { return c.id === state.current; })[0]; }

  // ---------- DOM helpers ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function td(text, cls) { return el("td", cls, text); }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function svg(tag, attrs, text) {
    var e = document.createElementNS(SVG, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }
  function today() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function charName(c, i) { return c.name.trim() || "Characteristic " + (i + 1); }
  var fix = S.fix;

  // ---------- form ----------
  (function buildStatic() {
    for (var n = S.MIN_N; n <= S.MAX_N; n++) { var o = el("option", null, String(n)); o.value = String(n); $("c-n").appendChild(o); }
    var box = $("rules"), list = $("rule-list"), k = $("k-rows");
    for (var id = 1; id <= 8; id++) {
      var lab = el("label"), cb = el("input");
      cb.type = "checkbox"; cb.setAttribute("data-rule", String(id));
      lab.appendChild(cb); lab.appendChild(el("span", "rule-text")); box.appendChild(lab);
      list.appendChild(el("li"));
    }
    for (n = S.MIN_N; n <= S.MAX_N; n++) {
      var c = S.CONSTANTS[n], tr = el("tr");
      tr.appendChild(td(String(n)));
      [c.A2, c.D3, c.D4, c.d2].forEach(function (v) { tr.appendChild(td(v.toFixed(3), "num")); });
      k.appendChild(tr);
    }
  })();

  function fillPicker() {
    var sel = $("c-pick"); clear(sel);
    state.chars.forEach(function (c, i) { var o = el("option", null, charName(c, i)); o.value = c.id; sel.appendChild(o); });
    sel.value = state.current;
  }
  function fillForm() {
    var c = current();
    $("c-name").value = c.name; $("c-unit").value = c.unit; $("c-lsl").value = c.lsl; $("c-usl").value = c.usl;
    $("c-n").value = String(c.n); $("c-data").value = c.data;
  }
  function fillSettings() {
    var s = state.settings;
    Array.prototype.forEach.call(document.querySelectorAll("[data-rule]"), function (cb) {
      var id = Number(cb.getAttribute("data-rule"));
      cb.checked = !!s.rules[id];
      cb.parentNode.querySelector(".rule-text").textContent = id + ". " + S.ruleText(id, s) + (S.ZONE_RULES.indexOf(id) >= 0 ? " (X-bar only)" : "");
    });
    Array.prototype.forEach.call($("rule-list").children, function (li, i) { li.textContent = S.ruleText(i + 1, s); });
    $("s-run").value = s.run; $("s-trend").value = s.trend; $("s-cpk").value = s.minCpk; $("s-ppk").value = s.minPpk;
  }

  // ---------- results ----------
  function render() {
    var c = current(), cfg = state.settings;
    var res = S.analyze(c, cfg);
    $("empty").hidden = state.chars.some(function (x) { return x.data.trim() !== ""; });
    var errs = c.data.trim() === "" ? res.errors.filter(function (e) { return e.indexOf("at least") < 0; }) : res.errors.concat((res.parseErrors || []).slice(0, 20));
    if (res.parseErrors && res.parseErrors.length > 20) errs.push("… and " + (res.parseErrors.length - 20) + " more");
    $("c-errors").textContent = errs.join("\n");
    $("report").hidden = !res.ok;
    if (!res.ok) return;

    var d = res.decimals, L = res.limits, cap = res.cap;
    var dm = d + 1, ds = d + 2;
    $("r-title").textContent = charName(c, state.chars.indexOf(c));
    var u = c.unit.trim() ? " " + c.unit.trim() : "";
    $("r-spec").textContent = [
      "LSL " + (res.lsl == null ? "—" : c.lsl.trim() + u), "USL " + (res.usl == null ? "—" : c.usl.trim() + u),
      "subgroup size " + res.n, res.subgroups.length + " subgroups, " + cap.count + " readings", "report " + today()
    ].join(" · ");
    var v = $("verdict"); v.className = "verdict st-" + res.verdict.status; v.textContent = res.verdict.text;
    var w = $("warnings"); clear(w);
    res.warnings.forEach(function (t) { w.appendChild(el("li", null, t)); });

    var tiles = $("tiles"); clear(tiles);
    function ok(val, min) { return val == null ? "st-none" : val >= min ? "st-capable" : "st-notcapable"; }
    [[fix(cap.cp, 2), "Cp", ok(cap.cp, cfg.minCpk)], [fix(cap.cpk, 2), "Cpk" + side(cap.cpu, cap.cpl), ok(cap.cpk, cfg.minCpk)],
      [fix(cap.pp, 2), "Pp", ok(cap.pp, cfg.minPpk)], [fix(cap.ppk, 2), "Ppk" + side(cap.ppu, cap.ppl), ok(cap.ppk, cfg.minPpk)],
      [String(cap.belowLSL + cap.aboveUSL), "Readings out of spec", cap.belowLSL + cap.aboveUSL ? "st-ooc" : ""],
      [fix(L.xbarbar, dm), "X̿ grand average" + (u ? " (" + u.trim() + ")" : ""), ""], [fix(L.rbar, dm), "R̄ average range" + (u ? " (" + u.trim() + ")" : ""), ""],
      [fix(cap.sigmaWithin, ds), "σ within (R̄ ÷ d₂)", ""], [fix(cap.sigmaOverall, ds), "σ overall", ""],
      [String(res.signals.length), "Out-of-control signals", res.signals.length ? "st-ooc" : "st-capable"]].forEach(function (t) {
      var x = el("div", "tile " + t[2]); x.appendChild(el("span", "n", t[0])); x.appendChild(el("span", "k", t[1])); tiles.appendChild(x);
    });

    var labels = res.subgroups.map(function (g) { return g.label; });
    drawChart($("chart-x"), L.xbars, L.x, res.flags.x, labels, { zones: true, d: dm, name: "X-bar chart", what: "X̄" });
    drawChart($("chart-r"), L.ranges, { cl: L.r.cl, ucl: L.r.ucl, lcl: L.r.lcl, sigma: 0 }, res.flags.r, labels, { zones: false, d: dm, name: "R chart", what: "R" });
    $("lim-x").textContent = "UCL " + fix(L.x.ucl, dm) + " · CL " + fix(L.x.cl, dm) + " · LCL " + fix(L.x.lcl, dm) + "  (X̿ ± A₂·R̄, A₂ = " + S.CONSTANTS[res.n].A2.toFixed(3) + ")";
    $("lim-r").textContent = "UCL " + fix(L.r.ucl, dm) + " · CL " + fix(L.r.cl, dm) + " · LCL " + fix(L.r.lcl, dm) + "  (D₄·R̄ and D₃·R̄, D₃ = " + S.CONSTANTS[res.n].D3.toFixed(3) + ", D₄ = " + S.CONSTANTS[res.n].D4.toFixed(3) + ")";

    var sb = $("sig-rows"); clear(sb);
    $("sig-count").textContent = res.signals.length ? "(" + res.signals.length + ")" : "";
    if (!res.signals.length) { var tr0 = el("tr"), c0 = td("None — no test flagged a point.", "fine"); c0.colSpan = 5; tr0.appendChild(c0); sb.appendChild(tr0); }
    res.signals.forEach(function (s) {
      var tr = el("tr");
      [String(s.index + 1), s.label, s.chart, String(s.rule), s.text].forEach(function (t) { tr.appendChild(td(t)); });
      sb.appendChild(tr);
    });

    var gh = $("g-head"); clear(gh);
    var htr = el("tr"); htr.appendChild(el("th", null, "#")); htr.appendChild(el("th", null, "Label"));
    for (var j = 1; j <= res.n; j++) htr.appendChild(el("th", "num", "X" + j));
    ["X̄", "R"].forEach(function (h) { htr.appendChild(el("th", "num", h)); });
    htr.appendChild(el("th", null, "Signals")); gh.appendChild(htr);
    var gb = $("g-rows"); clear(gb);
    res.subgroups.forEach(function (g, i) {
      var sig = res.flags.x[i].map(function (id) { return "X̄ " + id; }).concat(res.flags.r[i].map(function (id) { return "R " + id; }));
      var tr = el("tr", sig.length ? "flag" : null);
      tr.appendChild(td(String(i + 1))); tr.appendChild(td(g.label));
      g.raw.forEach(function (r) { tr.appendChild(td(r, "num")); });
      tr.appendChild(td(fix(L.xbars[i], dm), "num")); tr.appendChild(td(fix(L.ranges[i], d), "num"));
      tr.appendChild(td(sig.join(", ")));
      gb.appendChild(tr);
    });
  }
  function side(u, l) { return u != null && l == null ? " (upper only)" : l != null && u == null ? " (lower only)" : ""; }

  // Points joined by a line; dashed control limits; dotted 1- and 2-sigma zones on the X-bar chart.
  function drawChart(box, pts, lim, hits, labels, o) {
    clear(box);
    var W = 760, H = 250, L = 16, R = 112, T = 12, B = 28, w = W - L - R, h = H - T - B, N = pts.length;
    var lo = Math.min(lim.lcl, Math.min.apply(null, pts)), hi = Math.max(lim.ucl, Math.max.apply(null, pts));
    var pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.01 || 1;
    lo -= pad; hi += pad;
    function y(v) { return T + h - (v - lo) / (hi - lo) * h; }
    function x(i) { return L + (N === 1 ? w / 2 : i * w / (N - 1)); }
    var bad = hits.filter(function (hh) { return hh.length; }).length;
    var s = svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": o.name + " of " + N + " subgroups: centre line " + fix(lim.cl, o.d) + ", upper limit " + fix(lim.ucl, o.d) + ", lower limit " + fix(lim.lcl, o.d) + ". " + (bad ? bad + " point(s) flagged." : "No points flagged.") });
    s.appendChild(svg("line", { x1: L, y1: T + h, x2: L + w, y2: T + h, "class": "axis" }));
    if (o.zones && lim.sigma > 0) [-2, -1, 1, 2].forEach(function (z) {
      var v = lim.cl + z * lim.sigma;
      s.appendChild(svg("line", { x1: L, y1: y(v), x2: L + w, y2: y(v), "class": "zone" }));
    });
    [["UCL", lim.ucl, "lim"], ["CL", lim.cl, "cl"], ["LCL", lim.lcl, "lim"]].forEach(function (r) {
      s.appendChild(svg("line", { x1: L, y1: y(r[1]), x2: L + w, y2: y(r[1]), "class": r[2] }));
      s.appendChild(svg("text", { x: L + w + 6, y: y(r[1]) + 4 }, r[0] + " " + fix(r[1], o.d)));
    });
    var step = Math.max(1, Math.ceil(N / 16));
    for (var i = 0; i < N; i += step) s.appendChild(svg("text", { x: x(i), y: H - 8, "text-anchor": "middle" }, String(i + 1)));
    s.appendChild(svg("polyline", { points: pts.map(function (v, k) { return x(k).toFixed(1) + "," + y(v).toFixed(1); }).join(" "), "class": "line" }));
    pts.forEach(function (v, k) {
      var flagged = hits[k].length > 0;
      var c = svg("circle", { cx: x(k).toFixed(1), cy: y(v).toFixed(1), r: flagged ? 4.5 : 3, "class": flagged ? "pt bad" : "pt" });
      c.appendChild(svg("title", {}, "Subgroup " + (k + 1) + (labels[k] ? " (" + labels[k] + ")" : "") + ": " + o.what + " = " + fix(v, o.d) + (flagged ? " — test " + hits[k].join(", ") : "")));
      s.appendChild(c);
    });
    box.appendChild(s);
  }

  // ---------- events ----------
  function edited() { save(); render(); }
  [["c-name", "name"], ["c-unit", "unit"], ["c-lsl", "lsl"], ["c-usl", "usl"], ["c-data", "data"]].forEach(function (p) {
    $(p[0]).addEventListener("input", function () {
      current()[p[1]] = this.value;
      if (p[1] === "name") fillPicker();
      edited();
    });
  });
  $("c-n").addEventListener("change", function () { current().n = Number(this.value); edited(); });
  $("c-pick").addEventListener("change", function () { state.current = this.value; save(); fillForm(); render(); });
  $("c-new").addEventListener("click", function () {
    var c = newChar(); state.chars.push(c); state.current = c.id;
    save(); fillPicker(); fillForm(); render(); $("c-name").focus();
  });
  $("c-del").addEventListener("click", function () {
    var c = current();
    if (!window.confirm("Delete \"" + charName(c, state.chars.indexOf(c)) + "\" and its measurements from this browser?")) return;
    state.chars = state.chars.filter(function (x) { return x !== c; });
    if (!state.chars.length) state.chars.push(newChar());
    state.current = state.chars[0].id;
    save(); fillPicker(); fillForm(); render();
  });

  Array.prototype.forEach.call(document.querySelectorAll("[data-rule]"), function (cb) {
    cb.addEventListener("change", function () { state.settings.rules[Number(cb.getAttribute("data-rule"))] = cb.checked; edited(); });
  });
  [["s-run", "run", 5, 15], ["s-trend", "trend", 5, 10]].forEach(function (p) {
    $(p[0]).addEventListener("change", function () {
      state.settings[p[1]] = clampInt(this.value, p[2], p[3], state.settings[p[1]]);
      fillSettings(); edited();
    });
  });
  [["s-cpk", "minCpk"], ["s-ppk", "minPpk"]].forEach(function (p) {
    $(p[0]).addEventListener("change", function () { state.settings[p[1]] = posNum(this.value, state.settings[p[1]]); fillSettings(); edited(); });
  });
  $("s-reset").addEventListener("click", function () { state.settings = S.defaultConfig(); fillSettings(); edited(); });
  $("print").addEventListener("click", function () { window.print(); });

  // ---------- export / backup ----------
  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = el("a"); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function fileSafe(t) { return (t.trim() || "characteristic").replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 60); }
  function msg(text, good) { var m = $("io-msg"); m.textContent = text; m.className = good ? "errors ok" : "errors"; }
  $("csv").addEventListener("click", function () {
    var c = current();
    download("spc-" + fileSafe(c.name) + "-" + today() + ".csv", S.reportCSV(c, S.analyze(c, state.settings)), "text/csv");
  });
  $("backup").addEventListener("click", function () { download("spc-backup-" + today() + ".json", JSON.stringify(state, null, 1), "application/json"); });
  $("restore").addEventListener("change", function () {
    var f = this.files[0], input = this;
    if (!f) return;
    f.text().then(function (text) {
      var s = JSON.parse(text);
      if (!s || !Array.isArray(s.chars)) throw new Error("not a backup from this tool");
      if (!window.confirm("Replace all current characteristics with this backup (" + s.chars.length + " characteristics)?")) return;
      state = clean(s); // re-validated: a backup is a file from outside the app
      save(); fillPicker(); fillForm(); fillSettings(); render();
      msg("Backup restored: " + state.chars.length + " characteristics.", true);
    }).catch(function (e) { msg("Could not restore: " + e.message); }).then(function () { input.value = ""; });
  });

  // ---------- sample data ----------
  $("demo").addEventListener("click", function () {
    var rows = S.SAMPLE.split("\n");
    function timed(lines) { return lines.map(function (r, i) { return String(7 + Math.floor(i / 2)).padStart(2, "0") + ":" + (i % 2 ? "30" : "00") + "\t" + r.split(" ").join("\t"); }).join("\n"); }
    // second sample: the same process with tool wear pushing the size up over the last 10 subgroups
    var worn = rows.map(function (r, i) {
      var shift = i >= 15 ? (i - 14) * 0.0025 : 0;
      return r.split(" ").map(function (v) { return (Number(v) + shift).toFixed(3); }).join(" ");
    });
    var a = cleanChar({ name: "Sample: BRK-101 bore diameter", unit: "mm", lsl: "9.950", usl: "10.050", n: 5, data: timed(rows) });
    var b = cleanChar({ name: "Sample: PIN-033 OD (tool wear)", unit: "mm", lsl: "9.960", usl: "10.040", n: 5, data: timed(worn) });
    state.chars = state.chars.filter(function (c) { return c.data.trim() !== "" || c.name.trim() !== ""; }).concat([a, b]);
    state.current = a.id;
    save(); fillPicker(); fillForm(); render();
  });

  fillPicker(); fillForm(); fillSettings(); render();
})();
