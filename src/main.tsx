import {useEffect, useId, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {advance, asOf, execute, initialize, metrics, persist, priorPrices, restore, scenarios, securities, validation, type Scenario, type Side, type Ticker} from './engine.ts';
import './styles.css';

const currency = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'});
const money = (cents: number) => currency.format(cents / 100);
const percent = (ratio: number, signed = false) => (signed && ratio > 0 ? '+' : '') + (ratio * 100).toFixed(2) + '%';
const tone = (value: number) => value > .00001 ? 'positive' : value < -.00001 ? 'negative' : 'muted';
const signedMoney = (value: number) => (value > .00001 ? '+' : '') + money(Math.abs(value) < .00001 ? 0 : value);
const date = (day: number) => new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', year:'numeric', timeZone:'UTC'}).format(new Date(asOf(day)));
const colors = ['#62e4ae', '#83a9ff', '#e6ba74', '#b0a0f6', '#65c6d4', '#e493a9', '#afcb79', '#dba2e5', '#85c9a8', '#e3a480', '#a8b1dd', '#d3cd89'];
const prehistory = priorPrices();

function Help({label, children}: {label:string; children:ReactNode}) {
  const id = useId();
  return <span className="help"><button type="button" aria-label={label} aria-describedby={id}>?</button><span role="tooltip" id={id}>{children}</span></span>;
}

function Chart({values, labels, comparison, small = false}: {values:number[]; labels:string[]; comparison?: number[]; small?:boolean}) {
  const [cursor, setCursor] = useState<number | null>(null);
  const area = useId();
  const index = Math.min(cursor ?? values.length - 1, values.length - 1);
  const all = comparison ? [...values, ...comparison] : values;
  const [low, high] = all.reduce(([min, max], value) => [Math.min(min, value), Math.max(max, value)], [Infinity, -Infinity]);
  const padding = Math.max((high - low) * .12, high * .002, 1);
  const width = 640, height = small ? 112 : 218, left = 2, right = 638;
  const x = (i:number) => values.length === 1 ? left : left + (right - left) * i / (values.length - 1);
  const y = (value:number) => 8 + (high + padding - value) / (high - low + 2 * padding) * (height - 20);
  const path = (data:number[]) => data.length === 1 ? `M${left},${y(data[0])}H${right}` : data.map((v,i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ');
  const lines = [high + padding, (high + low) / 2, low - padding];
  const marker = cursor === null ? null : x(index);
  return <div className={'chart ' + (small ? 'chart-small' : '')}>
    {!small && <div className="chart-axis" aria-hidden="true">{lines.map(v => <span key={v}>${(v / 100 / 1000).toFixed(1)}k</span>)}</div>}
    <div className="plot">
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true"
        onPointerMove={event => {const rect=event.currentTarget.getBoundingClientRect(); setCursor(Math.max(0, Math.min(values.length - 1, Math.round((event.clientX - rect.left) / rect.width * (values.length - 1)))));}}
        onPointerLeave={() => setCursor(null)}>
        <defs><linearGradient id={area} x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#62e4ae" stopOpacity=".18"/><stop offset="1" stopColor="#62e4ae" stopOpacity="0"/></linearGradient></defs>
        {[8, (height - 4) / 2, height - 12].map(v => <path key={v} d={`M0 ${v}H640`} className="gridline"/>)}
        <path d={`${path(values)} L${right},${height} H${left} Z`} fill={`url(#${area})`}/>
        {comparison && <path d={path(comparison)} className="benchmark-line"/>}
        <path d={path(values)} className="portfolio-line"/>
        {marker !== null && <><path d={`M${marker} 0V${height}`} className="cursor-line"/><circle cx={marker} cy={y(values[index])} r="4" fill="#62e4ae"/></>}
      </svg>
      <div className="chart-dates"><span>{labels[0]}</span><span>{labels.length > 1 && labels.at(-1)}</span></div>
    </div>
    <div className="chart-readout">
      <output>{labels[index]} · {money(values[index])}{comparison && ` · VOO ${money(comparison[index])}`}</output>
      <label className="cursor-input">Chart date <input type="range" min="0" max={values.length - 1} value={index} disabled={values.length === 1} onChange={event => setCursor(Number(event.target.value))}/></label>
    </div>
  </div>;
}

function Modal({title, children, close}: {title:string; children:ReactNode; close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {ref.current?.showModal();}, []);
  return <dialog ref={ref} aria-labelledby={id} onCancel={event => {event.preventDefault(); close();}}>
    <div className="panel-heading"><h2 id={id}>{title}</h2><button type="button" className="subtle" onClick={close} aria-label="Close dialog">×</button></div>
    {children}
  </dialog>;
}

function App() {
  const [state, setState] = useState(restore);
  const [ticker, setTicker] = useState<Ticker>('AAPL');
  const [inspectedTicker, setInspectedTicker] = useState<Ticker>('AAPL');
  const [side, setSide] = useState<Side>('buy');
  const [quantity, setQuantity] = useState('10');
  const [range, setRange] = useState(0);
  const [group, setGroup] = useState<'Security' | 'Asset class'>('Security');
  const [sort, setSort] = useState<'value' | 'ticker' | 'unrealized'>('value');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [dialog, setDialog] = useState<'guide' | 'reset' | 'security' | null>(null);
  useEffect(() => {setStorageError(!persist(state));}, [state]);
  const data = metrics(state);
  const points = range ? state.points.slice(-range) : state.points;
  const tradeQuantity = /^\d+$/.test(quantity) ? Number(quantity) : NaN;
  const quote = data.prices[ticker];
  const amount = tradeQuantity > 0 && Number.isSafeInteger(tradeQuantity * quote) ? money(quote * tradeQuantity) : '—';
  const previous = state.points.at(-2)?.prices ?? prehistory.at(-2)!;
  const weights = new Map<string, number>();
  for (const row of data.holdings) {
    const name = group === 'Security' ? row.ticker : row.asset;
    weights.set(name, (weights.get(name) ?? 0) + row.value);
  }
  const allocation = [...weights, ['Cash', state.cash] as const].filter(([,value]) => value > 0);
  let runningWeight = 0;
  const slices = allocation.map(([label, value], i) => {
    const start = runningWeight;
    runningWeight += value / data.value * 100;
    const color = label === 'Cash' ? '#40536b' : colors[i % colors.length];
    return {label, value, color, segment: `${color} ${start}% ${runningWeight}%`};
  });
  const holdings = [...data.holdings].sort((a,b) => sort === 'ticker' ? a.ticker.localeCompare(b.ticker) : b[sort] - a[sort]);
  const meta = securities.find(row => row[0] === inspectedTicker)!;
  const quoteSeries = [...prehistory.slice(0,-1).map(p=>p[inspectedTicker]), ...state.points.slice(-30).map(p=>p.prices[inspectedTicker])].slice(-30);
  const quoteDates = quoteSeries.map((_, index) => date(state.day - quoteSeries.length + 1 + index));

  function submit(event: FormEvent) {
    event.preventDefault();
    setMessage('');
    const issue = validation(state, ticker, side, tradeQuantity);
    setError(issue);
    if (issue) return;
    setState(execute(state, ticker, side, tradeQuantity));
    setMessage(`${side === 'buy' ? 'Bought' : 'Sold'} ${tradeQuantity} ${ticker} at ${money(quote)}.`);
  }

  return <>
    <a className="skip" href="#overview">Skip to portfolio</a>
    <header className="topbar">
      <div className="shell top-inner">
        <a href="#overview" className="brand"><span className="logo" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M5 23l7-8 5 4 10-10m-7 0h7v7"/></svg></span> Market<span>Lab</span></a>
        <nav aria-label="Dashboard"><a href="#overview">Overview</a><a href="#markets">Markets</a><a href="#holdings">Holdings</a><a href="#activity">Activity</a></nav>
        <button className="subtle guide" type="button" onClick={() => setDialog('guide')}>Quick guide</button>
      </div>
    </header>
    <main className="shell" id="overview">
      <div className="title-row"><div><p className="eyebrow"><span className="status-dot"/> Fictional data · Virtual funds</p><h1>Portfolio overview</h1></div><div className="datebox"><span>Simulation date</span><strong aria-live="polite">{date(state.day)}</strong></div></div>
      <section className="metrics" aria-label="Portfolio metrics">
        <div><span>Portfolio value</span><strong>{money(data.value)}</strong><small>Cash + investments</small></div>
        <div><span>Available cash</span><strong>{money(state.cash)}</strong><small>Virtual buying power</small></div>
        <div><span>Invested value</span><strong>{money(data.invested)}</strong><small>Value of open positions</small></div>
        <div><span>Total P/L <Help label="About total profit and loss">Total portfolio value minus the original $100,000 of virtual capital.</Help></span><strong className={tone(data.profit)}>{signedMoney(data.profit)}</strong><small><span className={tone(data.roi)}>{percent(data.roi,true)}</span> total return</small></div>
      </section>
      <div className="dashboard-grid">
        <section className="panel performance" aria-labelledby="performance-title">
          <div className="panel-heading"><div><h2 id="performance-title">Portfolio performance</h2><p>Compare your portfolio with simulated VOO.</p></div>
            <div className="segmented" aria-label="Chart time range" role="group">{[[7,'7 sessions'],[30,'30 sessions'],[0,'All']].map(([value,label]) => <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(Number(value))}>{label}</button>)}</div>
          </div>
          <div className="legend"><span><i/> Portfolio</span><span><i/> VOO benchmark <Help label="About the benchmark">A virtual $100,000 invested in VOO at the start, revalued on the same simulated dates.</Help></span></div>
          <Chart key={range} values={points.map(p=>p.value)} labels={points.map(p=>date(p.day))} comparison={points.map(p=>p.benchmark)}/>
          {state.day === 0 && <p className="hint">Advance the simulation to see both lines over time.</p>}
        </section>
        <section className="panel ticket" id="trade" aria-labelledby="trade-title">
          <div className="panel-heading"><div><h2 id="trade-title">Trade ticket</h2><p>Trades fill at the current simulated price.</p></div></div>
          <form onSubmit={submit} noValidate>
            <div className="segmented trade-side" role="group" aria-label="Trade side">
              {(['buy','sell'] as const).map(value => <button key={value} type="button" aria-pressed={side === value} onClick={() => {setSide(value);setError('');setMessage('');}}>{value === 'buy' ? 'Buy' : 'Sell'}</button>)}
            </div>
            <div className="fields">
              <label>Security<select value={ticker} onChange={event => {setTicker(event.target.value as Ticker);setError('');setMessage('');}}>{securities.map(([symbol,name]) => <option key={symbol} value={symbol}>{symbol} · {name}</option>)}</select></label>
              <label>Shares<input inputMode="numeric" value={quantity} onChange={event => {setQuantity(event.target.value);setError('');setMessage('');}} aria-invalid={!!error} aria-describedby="trade-feedback"/></label>
            </div>
            <dl className="ticket-summary"><div><dt>Simulated price</dt><dd>{money(quote)}</dd></div><div><dt>Available cash</dt><dd>{money(state.cash)}</dd></div><div><dt>Shares owned</dt><dd>{state.holdings[ticker]?.quantity ?? 0}</dd></div><div><dt>Estimated {side === 'buy' ? 'cost' : 'proceeds'}</dt><dd>{amount}</dd></div></dl>
            <button className={side === 'sell' ? 'primary execute sell-execute' : 'primary execute'} type="submit">{side === 'buy' ? 'Buy' : 'Sell'} {ticker}</button>
            <p id="trade-feedback" role={error ? 'alert' : 'status'} className={error ? 'negative feedback' : 'positive feedback'}>{error || message}</p>
          </form>
        </section>
      </div>
      <section className="panel scenario" aria-labelledby="scenario-title">
        <div><h2 id="scenario-title">Market simulator</h2><p>Choose conditions, then advance the clock.</p></div>
        <div className="scenario-control"><label>Scenario<select value={state.scenario} onChange={event => setState({...state,scenario:event.target.value as Scenario})}>{Object.entries(scenarios).map(([key,[name]]) => <option value={key} key={key}>{name}</option>)}</select></label><p>{scenarios[state.scenario][1]}</p></div>
        <div className="advance" aria-label="Advance simulation" role="group">{[[1,'Next day'],[5,'Next week'],[21,'Next month']].map(([days,label]) => <button type="button" className="subtle" key={days} onClick={() => {setState(current => advance(current,Number(days)));setMessage('');setError('');}}>{label}</button>)}</div>
      </section>
      <div className="dashboard-grid lower">
        <section className="panel" id="markets" aria-labelledby="markets-title">
          <div className="panel-heading"><div><h2 id="markets-title">Market watch</h2><p>Select a security to view its price history and volatility.</p></div></div>
          <div className="table-scroll" tabIndex={0} aria-label="Market watch table"><table><thead><tr><th>Security</th><th>Sector / asset class</th><th>Price</th><th>Day change</th></tr></thead><tbody>
            {securities.map(([symbol,name,sector,asset]) => {const change = data.prices[symbol] / previous[symbol] - 1; return <tr key={symbol}><th scope="row"><button type="button" className="symbol" onClick={() => {setInspectedTicker(symbol);setDialog('security');}}>{symbol}<small>{name}</small></button></th><td>{sector}<small>{asset}</small></td><td>{money(data.prices[symbol])}</td><td className={tone(change)}>{percent(change,true)}</td></tr>;})}
          </tbody></table></div>
        </section>
        <section className="panel allocation" aria-labelledby="allocation-title">
          <div className="panel-heading"><div><h2 id="allocation-title">Allocation</h2><p>Weights include cash and open positions.</p></div></div>
          <div className="segmented" role="group" aria-label="Allocation grouping">{(['Security','Asset class'] as const).map(option => <button type="button" key={option} aria-pressed={group === option} onClick={() => setGroup(option)}>{option}</button>)}</div>
          <div className="donut" aria-hidden="true" style={{background:`conic-gradient(${slices.map(s=>s.segment).join(',')})`}}><div><strong>{percent(data.invested / data.value)}</strong><small>Invested</small></div></div>
          <ul className="allocation-list">{slices.map(slice => <li key={slice.label}><span><i style={{background:slice.color}}/>{slice.label}</span><strong>{percent(slice.value / data.value)}</strong></li>)}</ul>
        </section>
      </div>
      <section className="panel table-panel" id="holdings" aria-labelledby="holdings-title">
        <div className="panel-heading"><div><h2 id="holdings-title">Holdings</h2><p>Realized P/L <strong className={tone(state.realized)}>{signedMoney(state.realized)}</strong> · Unrealized P/L <strong className={tone(data.unrealized)}>{signedMoney(data.unrealized)}</strong></p></div><label>Sort by<select value={sort} onChange={e => setSort(e.target.value as typeof sort)}><option value="value">Market value</option><option value="ticker">Ticker</option><option value="unrealized">Unrealized P/L</option></select></label></div>
        {holdings.length ? <div className="table-scroll" tabIndex={0} aria-label="Holdings table"><table><thead><tr><th>Security</th><th>Shares</th><th>Avg. cost <Help label="About average cost">Total cost basis divided by shares held. Partial sales release basis at this average.</Help></th><th>Price</th><th>Market value</th><th>Unrealized P/L</th><th>Weight</th></tr></thead><tbody>
          {holdings.map(row => <tr key={row.ticker}><th scope="row"><button type="button" className="symbol" onClick={() => {setInspectedTicker(row.ticker);setDialog('security');}}>{row.ticker}<small>{row.name}</small></button></th><td>{row.quantity.toLocaleString('en-US')}</td><td>{money(row.average)}</td><td>{money(row.price)}</td><td>{money(row.value)}</td><td className={tone(row.unrealized)}>{signedMoney(row.unrealized)}</td><td>{percent(row.value / data.value)}</td></tr>)}
        </tbody></table></div> : <p className="empty">No open positions. Use the trade ticket to buy your first shares.</p>}
      </section>
      <section className="panel table-panel" id="activity" aria-labelledby="activity-title">
        <div className="panel-heading"><div><h2 id="activity-title">Transaction history</h2><p>Virtual trades listed newest first.</p></div><span className="count">{state.trades.length} trades</span></div>
        {state.trades.length ? <div className="table-scroll" tabIndex={0} aria-label="Transaction history table"><table><thead><tr><th>Date</th><th>Side</th><th>Security</th><th>Shares</th><th>Fill price</th><th>Value</th><th>Realized P/L</th></tr></thead><tbody>
          {[...state.trades].reverse().map(row => <tr key={row.id}><td>{date(row.day)}</td><td className={row.side === 'buy' ? 'positive' : 'negative'}>{row.side === 'buy' ? 'Buy' : 'Sell'}</td><th scope="row">{row.ticker}</th><td>{row.quantity}</td><td>{money(row.price)}</td><td>{money(row.value)}</td><td className={tone(row.realized)}>{row.side === 'sell' ? signedMoney(row.realized) : '—'}</td></tr>)}
        </tbody></table></div> : <p className="empty">No transactions yet.</p>}
      </section>
      <footer><div><strong>MarketLab · Fairfield University MKTG 2241</strong><p>Educational simulation only. MarketLab uses fictional market data and virtual funds. It executes no real trades and provides no investment advice.</p>{storageError && <p role="alert">Browser storage is unavailable. Progress will be lost when you leave.</p>}</div><button type="button" className="subtle reset" onClick={() => setDialog('reset')}>Reset simulation</button></footer>
    </main>
    {dialog === 'guide' && <Modal title="Quick guide" close={() => setDialog(null)}><ol className="tutorial"><li><strong>Build a position.</strong> Choose a ticker and buy whole shares with your $100,000 in virtual cash.</li><li><strong>Move time forward.</strong> Choose a market scenario and advance by 1, 5, or 21 trading sessions.</li><li><strong>Compare outcomes.</strong> Review portfolio returns against VOO and see how allocations shift. Selling realizes the difference between proceeds and the average cost of the shares sold.</li></ol></Modal>}
    {dialog === 'reset' && <Modal title="Reset simulation?" close={() => setDialog(null)}><p>Your positions, trade history, and timeline will be cleared. You’ll start again with $100,000 in virtual cash.</p><div className="modal-actions"><button className="subtle" type="button" onClick={() => setDialog(null)}>Cancel</button><button className="danger" type="button" onClick={() => {setState(initialize());setTicker('AAPL');setSide('buy');setQuantity('10');setRange(0);setGroup('Security');setSort('value');setError('');setMessage('');setDialog(null);}}>Confirm reset</button></div></Modal>}
    {dialog === 'security' && <Modal title={`${inspectedTicker} · ${meta[1]}`} close={() => setDialog(null)}><p>{meta[2]} · {meta[3]} · Fictional market data</p><div className="security-metrics"><strong>{money(data.prices[inspectedTicker])}</strong><span>Model annualized volatility {percent(meta[5])}</span></div><Chart small key={inspectedTicker} values={quoteSeries} labels={quoteDates}/><div className="modal-actions"><a className="primary" href="#trade" onClick={() => {
      setTicker(inspectedTicker);setError('');setMessage('');setDialog(null);
      requestAnimationFrame(() => document.querySelector<HTMLSelectElement>('.fields select')?.focus({preventScroll: true}));
    }}>Open trade ticket</a></div></Modal>}
  </>;
}

createRoot(document.getElementById('root')!).render(<App/>);
