import assert from 'node:assert/strict';
import test from 'node:test';
import {advance, asOf, execute, initialize, INITIAL, metrics, persist, priorPrices, restore, securities, validation} from '../src/engine.ts';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);

test('new portfolio has exactly $100,000, twelve fictional quotes and a matching benchmark', () => {
  const state = initialize();
  assert.equal(state.cash, INITIAL);
  assert.equal(metrics(state).value, INITIAL);
  assert.equal(metrics(state).roi, 0);
  assert.equal(metrics(state).invested, 0);
  assert.equal(Object.keys(metrics(state).prices).length, 12);
  assert.equal(state.points[0].benchmark, INITIAL);
  assert.equal(priorPrices().length, 30);
  assert.deepEqual(priorPrices().at(-1), state.points[0].prices);
});

test('execution rejects fractional, negative, zero, oversized, overspend and oversell quantities', () => {
  const state = initialize();
  for (const quantity of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.ok(validation(state, 'AAPL', 'buy', quantity));
    assert.throws(() => execute(state, 'AAPL', 'buy', quantity));
  }
  assert.throws(() => execute(state, 'AAPL', 'buy', 100_000), /Insufficient/);
  assert.throws(() => execute(state, 'AAPL', 'sell', 1), /more shares/);
  const affordable = Math.floor(INITIAL / metrics(state).prices.AAPL);
  assert.ok(execute(state, 'AAPL', 'buy', affordable).cash >= 0);
  assert.throws(() => execute(state, 'AAPL', 'buy', affordable + 1));
});

test('weighted average, partial sales, realized and unrealized P/L reconcile', () => {
  let state = execute(initialize(), 'AAPL', 'buy', 10);
  const first = metrics(state).prices.AAPL;
  assert.equal(state.cash, INITIAL - 10 * first);
  assert.equal(metrics(state).value, INITIAL);
  state = advance(state, 5);
  const second = metrics(state).prices.AAPL;
  state = execute(state, 'AAPL', 'buy', 5);
  const basis = 10 * first + 5 * second;
  close(metrics(state).holdings[0].average, basis / 15);
  state = advance(state, 5);
  const quote = metrics(state).prices.AAPL;
  state = execute(state, 'AAPL', 'sell', 4);
  const current = metrics(state);
  assert.equal(current.holdings[0].quantity, 11);
  close(current.holdings[0].average, basis / 15);
  close(state.realized, 4 * (quote - basis / 15));
  close(current.unrealized, 11 * (quote - basis / 15));
  close(current.profit, state.realized + current.unrealized);
  close(current.roi, (state.cash + 11 * quote) / INITIAL - 1);
  close(current.holdings[0].value / current.value + state.cash / current.value, 1);
  assert.equal(state.trades.at(-1).day, 10);
  assert.equal(state.trades.at(-1).value, 4 * quote);
  state = execute(state, 'AAPL', 'sell', 11);
  assert.equal(metrics(state).holdings.length, 0);
  close(metrics(state).profit, state.realized);
});

test('seeded time advances are reproducible and benchmark uses the same timeline', () => {
  const origin = execute(initialize(42), 'VOO', 'buy', 20);
  const one = advance(origin, 21);
  assert.deepEqual(one, advance(advance(origin, 5), 16));
  assert.notDeepEqual(one.points, advance(execute(initialize(43), 'VOO', 'buy', 20), 21).points);
  for (const point of one.points) {
    close(point.benchmark, INITIAL * point.prices.VOO / origin.points[0].prices.VOO);
    close(point.value, origin.cash + 20 * point.prices.VOO);
  }
  assert.equal(asOf(-1), '2025-01-03');
  assert.equal(asOf(4), '2025-01-10');
  assert.equal(asOf(5), '2025-01-13');
});

test('scenario directions differ across asset classes while all quotes remain positive', () => {
  const values = scenario => metrics(advance({...initialize(42),scenario},21)).prices;
  const bull = values('bull'), recession = values('recession'), tech = values('tech'), rates = values('rates');
  assert.ok(bull.NVDA > recession.NVDA && recession.NVDA > tech.NVDA);
  assert.ok(recession.BND > rates.BND);
  assert.ok(rates.JPM > recession.JPM);
  for (const [ticker] of securities) assert.ok(tech[ticker] > 0);
});

test('persistence restores positions, dates and seed, with fallback for corrupt storage', () => {
  const store = new Map();
  globalThis.localStorage = {setItem: (key,value) => store.set(key,value), getItem: key => store.get(key)};
  const state = advance(execute(initialize(), 'BND', 'buy', 21), 7);
  assert.equal(persist(state), true);
  assert.deepEqual(restore(), state);
  store.set('marketlab.sim.v1', '{bad json');
  assert.deepEqual(restore(), initialize());
  delete globalThis.localStorage;
});
