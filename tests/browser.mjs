import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';

const base = process.env.MARKETLAB_URL ?? 'http://127.0.0.1:4173/MarketLab/';
const chrome = process.env.CHROME_DEBUG_URL ?? 'http://127.0.0.1:9231';
const [page] = (await fetch(chrome + '/json/list').then(response => response.json())).filter(tab => tab.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener('open', resolve, {once:true}));
let sequence = 0;
const pending = new Map(), errors = [];
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') errors.push([message.params.entry.text, message.params.entry.url].filter(Boolean).join(' '));
  const call = pending.get(message.id);
  if (call) {
    pending.delete(message.id);
    message.error ? call.reject(message.error) : call.resolve(message.result);
  }
});
function send(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id,{resolve,reject});
    socket.send(JSON.stringify({id,method,params}));
  });
}
async function js(expression) {
  const response = await send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true});
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  return response.result.value;
}
async function wait(expression) {
  for (let i=0;i<45;i++) {
    try {if (await js(expression)) return;} catch {}
    await new Promise(resolve=>setTimeout(resolve,75));
  }
  throw new Error('Timed out: ' + expression);
}
const q = value => JSON.stringify(value);
const text = selector => js(`document.querySelector(${q(selector)})?.textContent`);
const click = selector => js(`document.querySelector(${q(selector)}).click()`);
const includes = (selector, value) => wait(`document.querySelector(${q(selector)})?.textContent.includes(${q(value)})`);
const input = (selector,value) => js(`(() => {
  const el = document.querySelector(${q(selector)});
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set;
  setter.call(el,${q(value)});
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input',{bubbles:true}));
})()`);
async function key(key, code, keyCode) {
  for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:keyCode});
}
async function capture(width, label) {
  const {data} = await send('Page.captureScreenshot',{format:'png'});
  mkdirSync('screenshots',{recursive:true});
  writeFileSync(`screenshots/marketlab-${label}-${width}.png`,Buffer.from(data,'base64'));
}
await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');

try {
  for (const width of [320,390,768,1440]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:960,deviceScaleFactor:1,mobile:width<=390});
    await send('Page.navigate',{url:base + '?qa=' + width});
    await wait('document.querySelectorAll("#markets tbody tr").length === 12');
    await click('.reset');
    await click('.danger');
    await includes('.metrics','$100,000.00');
    assert.equal(await js('innerWidth'),width);
    assert.equal(await js('document.documentElement.scrollWidth'),width);
    await click('.guide');
    await includes('dialog','Build a position');
    await key('Escape','Escape',27);
    await wait('!document.querySelector("dialog")');
    await click('.execute');
    await includes('#trade-feedback','Bought 10 AAPL');
    await includes('.metrics','$98,080.00');
    await includes('#holdings','AAPL');
    await input('.fields input','0');
    await click('.execute');
    await includes('#trade-feedback','positive whole-share quantity');
    await input('.fields input','100000');
    await click('.execute');
    await includes('#trade-feedback','Insufficient virtual cash');
    await click('.trade-side button:nth-child(2)');
    await input('.fields input','11');
    await click('.execute');
    await includes('#trade-feedback','cannot sell more shares');
    await input('.scenario select','tech');
    await includes('.scenario','Technology and growth');
    await click('.advance button:first-child');
    await includes('.datebox','Jan 7, 2025');
    await click('.advance button:nth-child(2)');
    await includes('.datebox','Jan 14, 2025');
    await click('.advance button:nth-child(3)');
    await includes('.datebox','Feb 12, 2025');
    await input('.fields input','4');
    await click('.execute');
    await includes('#trade-feedback','Sold 4 AAPL');
    await includes('#activity','2 trades');
    await wait('document.querySelector("#holdings tbody tr td").textContent === "6"');
    await click('.performance .segmented button:first-child');
    assert.equal(await js('document.querySelector(".performance .segmented button:first-child").getAttribute("aria-pressed")'),'true');
    assert.equal(await js('document.querySelector(".performance input[type=range]").max'),'6');
    const details = await text('.performance output');
    await js('document.querySelector(".performance input[type=range]").focus()');
    await key('ArrowLeft','ArrowLeft',37);
    await wait(`document.querySelector(".performance output").textContent !== ${q(details)}`);
    await js('document.querySelector(".performance svg").scrollIntoView({block:"center"})');
    const point = await js(`(() => {
      const rect = document.querySelector('.performance .plot svg').getBoundingClientRect();
      return {x: rect.left + 3, y: rect.top + rect.height / 2};
    })()`);
    const beforeHover = await text('.performance output');
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await wait(`document.querySelector(".performance output").textContent !== ${q(beforeHover)}`);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
    await click('.performance .segmented button:nth-child(2)');
    assert.equal(await js('document.querySelector(".performance input[type=range]").max'),'27');
    await click('.performance .segmented button:nth-child(3)');
    await click('.allocation .segmented button:nth-child(2)');
    await includes('.allocation-list','Equity');
    await click('#markets tbody tr:nth-child(12) .symbol');
    await includes('dialog','BND');
    await includes('dialog','7.00%');
    await key('Escape','Escape',27);
    await wait('!document.querySelector("dialog")');
    assert.equal(await js('document.querySelector(".fields select").value'),'AAPL');
    await click('#markets tbody tr:nth-child(12) .symbol');
    await includes('dialog','BND');
    await click('dialog .primary');
    await wait('location.hash === "#trade" && !document.querySelector("dialog")');
    assert.equal(await js('document.querySelector(".fields select").value'),'BND');
    await js('history.replaceState(null, "", location.pathname + location.search); scrollTo(0,0)');
    await wait('scrollY === 0');
    const clipped = await js(`[...document.querySelectorAll('.panel,.metrics>div,.top-inner,.datebox,.advance,footer')].filter(el => {
      const r=el.getBoundingClientRect(); return r.left<-.5||r.right>innerWidth+.5||el.scrollWidth>el.clientWidth+1;
    }).map(el=>el.className)`);
    assert.deepEqual(clipped,[]);
    assert.equal(await js('document.documentElement.scrollWidth'),width);
    if (width === 390 || width === 1440) await capture(width,'portfolio');
    await send('Page.reload');
    await includes('#activity','2 trades');
    await includes('.datebox','Feb 12, 2025');
    await includes('.scenario','Technology and growth');
    await click('.reset');
    await click('.modal-actions .subtle');
    await includes('#activity','2 trades');
    await click('.reset');
    await click('.danger');
    await includes('#activity','No transactions yet');
    await includes('.datebox','Jan 6, 2025');
    await includes('.metrics','$100,000.00');
    console.log(`${width}px: buy, partial sale, invalid trades, scenario, all time steps, chart ranges and keyboard, watchlist detail, allocation, persistence and reset passed`);
  }
  assert.deepEqual(errors,[]);
  console.log('No browser errors or page-level horizontal overflow.');
} finally {socket.close();}
