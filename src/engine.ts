export const INITIAL = 10_000_000;
export const START = '2025-01-06';

export const securities = [
  ['AAPL', 'Apple', 'Technology', 'Equity', 192, .27],
  ['MSFT', 'Microsoft', 'Technology', 'Equity', 386, .24],
  ['NVDA', 'NVIDIA', 'Technology', 'Equity', 117, .49],
  ['AMZN', 'Amazon', 'Consumer', 'Equity', 182, .32],
  ['GOOGL', 'Alphabet', 'Communication', 'Equity', 158, .30],
  ['JPM', 'JPMorgan Chase', 'Financials', 'Equity', 204, .25],
  ['XOM', 'Exxon Mobil', 'Energy', 'Equity', 106, .29],
  ['TSLA', 'Tesla', 'Consumer', 'Equity', 248, .58],
  ['VOO', 'S&P 500 ETF', 'Broad market', 'Equity ETF', 476, .17],
  ['QQQ', 'Nasdaq-100 ETF', 'Growth', 'Equity ETF', 418, .23],
  ['SCHD', 'Dividend Equity ETF', 'Dividend', 'Equity ETF', 28, .15],
  ['BND', 'Total Bond Market ETF', 'Fixed income', 'Bond ETF', 73, .07],
] as const;
export type Ticker = typeof securities[number][0];
export type Side = 'buy' | 'sell';
export const scenarios = {
  normal: ['Normal conditions', 'Ordinary volatility with modest equity drift. Bonds tend to move less.'],
  bull: ['Bull market', 'Risk appetite favors equities, especially growth. Bonds get a smaller boost.'],
  recession: ['Recession', 'Equities face broad losses. Bonds may benefit as investors seek safety.'],
  tech: ['Technology crash', 'Technology and growth securities face the most pressure. Other sectors move less.'],
  rates: ['Interest-rate shock', 'Rising rates pressure bonds and growth stocks. Financials hold up better in this model.'],
} as const;
export type Scenario = keyof typeof scenarios;
type Holding = {quantity: number; basis: number};
type Prices = Record<Ticker, number>;
type Trade = {id: number; day: number; ticker: Ticker; side: Side; quantity: number; price: number; value: number; realized: number};
type Point = {day: number; prices: Prices; value: number; benchmark: number};
export type Simulation = {day: number; cash: number; holdings: Partial<Record<Ticker, Holding>>; trades: Trade[]; points: Point[]; seed: number; scenario: Scenario; realized: number};

function random(seed: number) {
  const next = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return [next, (next + 0.5) / 4294967296] as const;
}

export function initialPrices(): Prices {
  return Object.fromEntries(securities.map(([ticker, , , , price]) => [ticker, price * 100])) as Prices;
}

export function initialize(seed = 2241): Simulation {
  return {day: 0, cash: INITIAL, holdings: {}, trades: [], points: [{day: 0, prices: initialPrices(), value: INITIAL, benchmark: INITIAL}], seed, scenario: 'normal', realized: 0};
}

export function asOf(day: number) {
  const date = new Date(START + 'T12:00:00Z');
  const weeks = Math.floor(day / 5);
  date.setUTCDate(date.getUTCDate() + weeks * 7 + (day - weeks * 5));
  return date.toISOString().slice(0, 10);
}

export function metrics(state: Simulation) {
  const prices = state.points.at(-1)!.prices;
  const holdings = securities.flatMap(([ticker, name, , asset]) => {
    const holding = state.holdings[ticker];
    if (!holding) return [];
    const price = prices[ticker];
    const value = price * holding.quantity;
    return [{ticker, name, asset, ...holding, price, value, average: holding.basis / holding.quantity, unrealized: value - holding.basis}];
  });
  const invested = holdings.reduce((total, row) => total + row.value, 0);
  const value = state.cash + invested;
  const unrealized = holdings.reduce((total, row) => total + row.unrealized, 0);
  return {prices, holdings, invested, value, unrealized, profit: value - INITIAL, roi: value / INITIAL - 1};
}

export function validation(state: Simulation, ticker: Ticker, side: Side, quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) return 'Enter a positive whole-share quantity.';
  const value = state.points.at(-1)!.prices[ticker] * quantity;
  if (!Number.isSafeInteger(value)) return 'Enter a smaller quantity.';
  if (side === 'buy' && value > state.cash) return 'Insufficient virtual cash.';
  if (side === 'sell' && quantity > (state.holdings[ticker]?.quantity ?? 0)) return 'You cannot sell more shares than you own.';
  return '';
}

export function execute(state: Simulation, ticker: Ticker, side: Side, quantity: number): Simulation {
  const error = validation(state, ticker, side, quantity);
  if (error) throw new Error(error);
  const price = state.points.at(-1)!.prices[ticker];
  const value = price * quantity;
  const old = state.holdings[ticker] ?? {quantity: 0, basis: 0};
  const released = side === 'sell' ? old.basis * quantity / old.quantity : 0;
  const realized = side === 'sell' ? value - released : 0;
  const holdings = {...state.holdings};
  const remaining = old.quantity + (side === 'buy' ? quantity : -quantity);
  if (remaining) holdings[ticker] = {quantity: remaining, basis: old.basis + (side === 'buy' ? value : -released)};
  else delete holdings[ticker];
  return {
    ...state, holdings, cash: state.cash + (side === 'buy' ? -value : value),
    realized: state.realized + realized,
    trades: [...state.trades, {id: state.trades.length + 1, day: state.day, ticker, side, quantity, price, value, realized}],
  };
}

function drift(scenario: Scenario, sector: string, asset: string) {
  const bond = asset === 'Bond ETF';
  const tech = ['Technology', 'Growth', 'Communication'].includes(sector);
  switch (scenario) {
    case 'normal': return bond ? .00012 : .00035;
    case 'bull': return bond ? .00025 : tech ? .0036 : .0027;
    case 'recession': return bond ? .0012 : sector === 'Consumer' ? -.0051 : -.0039;
    case 'tech': return bond ? .00055 : tech ? -.0105 : sector === 'Broad market' ? -.0035 : -.0008;
    case 'rates': return bond ? -.0045 : tech ? -.0048 : sector === 'Financials' ? .0006 : -.0021;
  }
}

function move(prices: Prices, seed: number, scenario: Scenario, day: number): [Prices, number] {
  let sample: number;
  [seed, sample] = random(seed);
  const common = sample * 2 - 1;
  const next = {} as Prices;
  for (const [ticker, , sector, asset, , volatility] of securities) {
    [seed, sample] = random(seed);
    const market = asset === 'Bond ETF' ? -.2 * common : common;
    const noise = (market * .65 + (sample * 2 - 1) * .55) * volatility / Math.sqrt(252) * Math.sqrt(3);
    const tilt = drift(scenario, sector, asset);
    const shock = scenario === 'normal' ? 1 : 1.25;
    next[ticker] = Math.max(1, Math.round(prices[ticker] * (1 + tilt + noise * shock + Math.sin(day * .8) * .00035)));
  }
  return [next, seed];
}

export function advance(state: Simulation, sessions: number): Simulation {
  let {seed, day} = state;
  const points = [...state.points];
  for (let i = 0; i < sessions; i++) {
    const [prices, nextSeed] = move(points.at(-1)!.prices, seed, state.scenario, ++day);
    seed = nextSeed;
    const value = securities.reduce((total, [ticker]) => total + prices[ticker] * (state.holdings[ticker]?.quantity ?? 0), state.cash);
    points.push({day, prices, value, benchmark: INITIAL * prices.VOO / points[0].prices.VOO});
  }
  return {...state, points, seed, day};
}

export function priorPrices() {
  // Backfill a deterministic illustrative quotation history ending at the entry prices.
  let seed = 90125;
  let prices = initialPrices();
  const series = [prices];
  for (let i = 0; i < 29; i++) {
    [prices, seed] = move(prices, seed, 'normal', i);
    series.push(prices);
  }
  return series.reverse();
}

const KEY = 'marketlab.sim.v1';
export function restore(): Simulation {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Simulation;
      if (Number.isSafeInteger(saved.day) && Number.isSafeInteger(saved.cash) &&
          saved.points?.length === saved.day + 1 && saved.points.at(-1)?.prices &&
          Array.isArray(saved.trades) && saved.holdings && Object.hasOwn(scenarios, saved.scenario)) return saved;
    }
  } catch {
    // Storage can be unavailable or the saved snapshot can be corrupt.
  }
  return initialize();
}

export function persist(state: Simulation) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; }
  catch { return false; }
}
