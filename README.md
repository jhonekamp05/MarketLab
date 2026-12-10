# MarketLab

An interactive stock market and portfolio simulator for Fairfield University’s MKTG 2241 Digital Marketing take-home exam. Every run starts with $100,000 in virtual cash. All prices and results are fictional. MarketLab executes no real trades and provides no investment advice.

## Run locally

Requires Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the local URL Vite prints with the `/MarketLab/` path. For a production preview, use `npm run build` followed by `npm run preview`.

## How the simulator works

- Buy or sell whole shares of AAPL, MSFT, NVDA, AMZN, GOOGL, JPM, XOM, TSLA, VOO, QQQ, SCHD, and BND. Orders fill immediately at the displayed fictional quote. The engine validates available cash, whole shares, and shares owned. There are no fees, taxes, dividends, leverage, or short sales.
- Choose one of five conditions and advance by 1, 5, or 21 trading sessions. The model generates reproducible returns with a seeded pseudo-random generator, shared market movement, security-specific noise, and scenario-specific drift. Dates advance on weekdays without a holiday calendar. The quotation chart includes fictional pre-start history.
- Portfolio value is cash plus marked-to-market holdings. Return is portfolio value divided by starting capital minus one. Unrealized P/L is market value less remaining basis. A partial sale releases the proportional weighted-average basis, so realized P/L is the sale proceeds less that released basis. Transactions and quotes use integer cents. Fractional cents in weighted-average basis are retained internally until formatting.
- The VOO benchmark invests an equivalent $100,000 at the starting VOO quote and is marked on the same timeline. Portfolio chart ranges show the last 7 or 30 trading sessions, or the full run. The chart date slider supports keyboard inspection. Allocation weights include virtual cash.
- Positions, cash, scenarios, timeline, transactions, and the random generator state are stored in this browser’s local storage. Reset clears the simulation after confirmation. Browser storage stays local. No accounts, backend, or market-data feeds are used.

## Checks

```sh
npm test
npm run build
```

The Node test suite covers order validation, financial reconciliation, weighted-average basis and partial sales, benchmark alignment, seeded behavior, scenario effects, and persistence. The browser suite requires a local preview and a test Chrome instance with DevTools on port 9231. Run `node tests/browser.mjs`. It tests four viewport widths, resets its own test simulation, and writes screenshots to the ignored `screenshots/` folder. Use a separate Chrome profile for the tests because they reset MarketLab state on the preview origin.

## GitHub Pages

Vite builds for the `/MarketLab/` base path. The manual `Deploy MarketLab to Pages` workflow builds and tests the app, then uploads only `dist/`. For deployment, configure the repository’s Pages source as GitHub Actions and run the workflow on the main branch.
