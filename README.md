# SPC control chart & Cp/Cpk calculator

A free, browser-only tool for small shops whose customers ask for **X-bar/R charts and
Cp/Cpk** on critical characteristics. Paste your subgroup measurements and get live
control charts, **Cp, Cpk, Pp, Ppk**, out-of-control flags and a printable / CSV report —
one characteristic at a time, as many characteristics as you need. Part of the
**Open MSME** family of free tools for micro and small businesses in **India and the
Philippines**.

Live: <https://sreenivas-sadhu-prabhakara.github.io/spc-control-chart-cp-cpk-calculator/>

## What it does

- **Characteristics**: keep any number (e.g. "BRK-101 bore diameter"), each with unit,
  lower and/or upper spec limit and subgroup size (2–10).
- **Data entry**: one subgroup per line, readings separated by spaces, commas or tabs —
  paste rows straight from a spreadsheet. A non-numeric first column (time, date, lot) is
  kept as the subgroup label; header rows are ignored; bad lines are listed by line number.
- **X-bar and R charts** drawn live, with centre line, control limits and 1σ / 2σ zones;
  flagged points are shown in red with a tooltip.
- **Capability**: Cp, Cpk (with Cpu/Cpl for one-sided specs), Pp, Ppk, within- and
  overall sigma, and a count of readings outside the spec limits.
- **Out-of-control flags**: Nelson's eight tests on the X-bar chart (tests 1–3 also on the
  R chart), each switchable, with editable run and trend lengths.
- **Verdict**: "not in statistical control" takes priority over any capability figure;
  otherwise Cpk and Ppk are compared with minimums you set (defaults 1.33 / 1.67).
- **Report**: print / save as PDF (inputs hidden), or export a CSV with the summary and
  every subgroup's X̄, R and signals. JSON backup and restore of all characteristics.

## Who it's for

Machine shops, press shops, casting and plastics suppliers asked by an OEM or tier-1
customer to hold process capability on key dimensions, who cannot justify a dedicated SPC
software licence.

## Named rules and methods it implements

| Rule / method | What the tool does |
|---|---|
| Shewhart X-bar/R control chart | Subgroup average and range; limits X̿ ± A₂·R̄ and D₃·R̄ … D₄·R̄ |
| Control chart constants A₂, D₃, D₄, d₂ (as tabulated in the AIAG SPC reference manual, ASTM E2587 and standard texts) | Built-in table for n = 2–10, shown on the page; a test checks A₂ = 3 ÷ (d₂·√n) |
| Process capability Cp, Cpk (within-subgroup σ = R̄ ÷ d₂) | Cp = (USL − LSL) ÷ 6σ; Cpk = min(USL − X̿, X̿ − LSL) ÷ 3σ; one-sided specs give Cpu or Cpl only |
| Process performance Pp, Ppk (overall sample σ, n − 1) | Same formulas with the standard deviation of all readings |
| Nelson rules (L. S. Nelson, *Journal of Quality Technology*, 1984) | All eight tests; run length (test 2) and trend length (test 3) editable because customer manuals differ — many use 7 |
| Customer SPC requirements / IATF 16949 (statistical tools and process studies for special characteristics) | Produces the charts and indices customers ask for. Minimum Cpk/Ppk are your inputs (defaults 1.33 / 1.67 are common figures — check your customer's manual and control plan). The tool does not interpret the standard's clauses |
| RFC 4180 (CSV) | Quoted fields; text cells starting with `= + - @` are prefixed to stop spreadsheet formula injection |

## Install and run

Static page — no build step, no dependencies, no network calls:

```sh
git clone https://github.com/Sreenivas-Sadhu-Prabhakara/spc-control-chart-cp-cpk-calculator
cd spc-control-chart-cp-cpk-calculator
python3 -m http.server 8395
```

Then open <http://localhost:8395/>. Run the tests of the core logic (Node 18+):

```sh
node --test
```

The calculations are in `assets/spc.js` (pure functions, no DOM); the UI is
`assets/app.js`.

## Scope and accuracy

- **Data stays in your browser** (localStorage). Nothing is uploaded. Clearing browser data
  deletes it — download a backup regularly.
- **X-bar/R only**, subgroups of 2–10, every subgroup complete. No X-bar/s, individuals
  (I-MR), attribute (p, np, c, u) charts, and no variable subgroup sizes — incomplete lines
  are reported and left out.
- **Limits are always computed from the data entered.** There is no option to freeze limits
  from an earlier study or to exclude subgroups with a known assignable cause; delete or
  comment out (`#`) those lines and the limits are recalculated.
- **Normality is assumed** for Cp/Cpk/Pp/Ppk; there is no normality test, no non-normal
  capability method and no expected-PPM estimate. Gauge adequacy (MSA / gauge R&R) is not
  checked — capability from a coarse gauge is meaningless, and the tool warns only when
  every range is zero.
- Zone tests (4–8) are applied to the X-bar chart only, with σ of the averages taken as
  A₂·R̄ ÷ 3. A signal is marked on the point that completes the pattern.
- Fewer than 25 subgroups gives a "preliminary limits" warning; that number is common
  guidance, not a rule from any one standard.
- Measurements are plain decimal numbers (no exponent notation); statistics use ordinary
  floating-point arithmetic, which is ample for dimensional data. No money is handled.

MIT licensed. Part of Open MSME — <https://sreenivas-sadhu-prabhakara.github.io/openmsme/>.
