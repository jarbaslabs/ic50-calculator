# IC50 Calculator (in the browser)

Free online IC50 / EC50 calculator: paste dose-response data, get a four-parameter logistic (4PL) fit and a
journal-sized figure. Everything runs in your browser: no account, no upload, no cookies.

**Use it: https://ic50.jarbaslabs.dev/**

- [IC50 calculator](https://ic50.jarbaslabs.dev/) (inhibition curves)
- [EC50 calculator](https://ic50.jarbaslabs.dev/ec50-calculator/) (agonist / activation curves)
- [4PL calculator / ELISA standard curve](https://ic50.jarbaslabs.dev/4pl-calculator/) (fit standards, back-calculate unknown samples with dilution factor and out-of-range flags)
- [ELISA standard curve calculator](https://ic50.jarbaslabs.dev/elisa-standard-curve-calculator/) (4PL standard curve, unknowns with dilution, replicate %CV per standard and sample, flagged above 20%)
- [Free GraphPad Prism alternative](https://ic50.jarbaslabs.dev/graphpad-prism-alternative/) (what it does and does not do vs Prism)
- [How to calculate IC50 in Excel](https://ic50.jarbaslabs.dev/how-to-calculate-ic50-in-excel/) (log10, normalization, 4PL with Solver, limits)
- [Hill slope calculator](https://ic50.jarbaslabs.dev/hill-slope/) (fit or fix the Hill coefficient, what its sign and size mean)
- [IC50 計算サイト (Japanese)](https://ic50.jarbaslabs.dev/ja/) (same calculator, errors and warnings in Japanese)

## API and MCP server (for AI agents)
Same engine, no key, no account (30 calls/min per IP; up to 400 points per fit, 2000 samples):
- Remote MCP (Streamable HTTP, stateless): `https://ic50.jarbaslabs.dev/mcp`, tools `fit_dose_response` and
  `interpolate_samples`. Listed in the official MCP Registry as `dev.jarbaslabs.ic50/ic50-calculator`.
- REST: `POST /api/fit` and `POST /api/interpolate`, described in [openapi.json](https://ic50.jarbaslabs.dev/openapi.json);
  summary for LLMs in [llms.txt](https://ic50.jarbaslabs.dev/llms.txt).

    curl -s https://ic50.jarbaslabs.dev/api/fit -H 'Content-Type: application/json' \
      -d '{"doses":[0.01,0.1,1,10,100,1000],"responses":[100,95,70,30,5,1]}'

Code in `worker/` (Cloudflare Worker: routing, MCP, tools, OpenAPI, per-IP limiter as a Durable Object) and
`registry/server.json`.

## What it does
- 4PL fit (Levenberg-Marquardt) with Bottom, Top, LogIC50 and Hill slope, plus the 95% confidence interval of the IC50
  (asymptotic standard error of LogIC50 times the t quantile).
- Paste straight from Excel or Google Sheets: tab, comma, or `;` with decimal comma; optional header row.
- Figure export as SVG or PNG (300 / 600 dpi, DPI written into the file) at journal column widths (85, 120, 180 mm).
- Results table you can paste back into a spreadsheet, and a short methods paragraph for your paper.

One curve per fit for now. The web page takes up to 10000 pasted rows (clear error above that); the API and MCP take up to 400 points per fit and 2000 samples. No weighting (1/Y²) and no TIFF export yet.

## Validation
`test/drc-validation.test.js` fits the `ryegrass` data set of the R package drc (24 points) and checks it against the
LL.4 fit published in Ritz and Streibig (2005), Journal of Statistical Software 12(5): EC50, Hill slope, Bottom and Top
agree to about 5 significant digits. Standard errors differ by up to ~1.4% because we use the Gauss-Newton covariance
s²(J'J)⁻¹ (like GraphPad Prism) while drc inverts the full Hessian; the test shows both.

## Run locally
Node 24, no dependencies.

    npm test         # node --test
    npm run build    # dist/ = site/ + src/ as dist/lib/
    npm run serve    # build and serve dist/

## Layout
- `src/fit4pl.js` 4PL fit, t quantile, summaries (pure ES module, browser and Node)
- `src/parse.js` paste parser
- `src/plot.js` SVG figure, results table, methods text
- `src/pngdpi.js` writes DPI into exported PNGs
- `src/inverse4pl.js` back-calculates unknown samples from a standard curve
- `src/messages-ja.js` Japanese error and warning messages, picked by the page `<html lang>`
- `site/` the pages
- `worker/` API and remote MCP server (Cloudflare Worker)
- `registry/server.json` MCP Registry entry
- `tools/make-favicon.js` regenerates the favicons

Issues and corrections welcome. MIT licensed. By [Jarbas Labs](https://jarbaslabs.dev/).
