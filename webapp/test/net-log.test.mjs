import assert from 'node:assert/strict';
import test from 'node:test';

// A fake XMLHttpRequest: `server(method, url, body)` answers {status, text}.
let server = () => ({ status: 0, text: '' });
const sent = [];
class FakeXHR {
  open(method, url) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader() {}
  send(body) {
    sent.push({ method: this.method, url: this.url, body });
    const answer = server(this.method, this.url, body);
    this.status = answer.status;
    this.responseText = answer.text;
    queueMicrotask(() => (answer.status ? this.onload() : this.onerror()));
  }
}

const timers = [];
const windowListeners = {};
globalThis.XMLHttpRequest = FakeXHR;
Object.defineProperty(globalThis, 'navigator', {
  value: { userAgent: 'Cobalt/23.lts.6 test' },
  configurable: true
});
globalThis.window = {
  localStorage: {},
  dispatchEvent() {},
  console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
  addEventListener(type, fn) {
    windowListeners[type] = fn;
  }
};
globalThis.document = { addEventListener() {}, dispatchEvent() {} };
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn) => {
  timers.push(fn);
  return 0;
};

const netLog = await import('../src/net-log.js');
const { configWrite } = await import('../src/config.js');

const tick = async () => {
  timers.forEach((fn) => fn());
  await new Promise((r) => setTimeout(r, 0));
};

test('formatLine joins arguments, objects as JSON, errors with message', () => {
  assert.equal(
    netLog.formatLine('info', ['a', 1, { b: 2 }]),
    '[console.info] a 1 {"b":2}'
  );
  assert.match(
    netLog.formatLine('error', [new TypeError('x')]),
    /^\[console\.error\] TypeError: x/
  );
  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(
    netLog.formatLine('log', [cyclic]),
    '[console.log] [object Object]'
  );
  assert.ok(netLog.formatLine('log', ['y'.repeat(5000)]).length < 1600);
  assert.equal(netLog.formatLine('log', ['a\nb']), '[console.log] a\n    b');
});

test('console calls are sent to the first answering port, in one batch', async () => {
  server = (method, url) => {
    if (url === 'http://127.0.0.1:8100/logyt/info')
      return { status: 404, text: '' };
    if (url === 'http://127.0.0.1:8101/logyt/info') {
      return {
        status: 200,
        text: '{"port":8101,"urls":["http://192.168.0.167:8101/logyt"]}'
      };
    }
    if (method === 'POST' && url === 'http://127.0.0.1:8101/logyt/push')
      return { status: 204, text: '' };
    return { status: 0, text: '' };
  };
  let announced = '';
  netLog.onNetLogUrl((url) => (announced = url));
  netLog.installNetLog(); // takes the fake setInterval above
  globalThis.setInterval = realSetInterval;
  window.console.info('[ytaf appearance]', 'logo=hidden');
  window.console.error('boom');
  windowListeners.error({
    error: new Error('bad'),
    filename: 'x.js',
    lineno: 1,
    colno: 2
  });

  await tick(); // discovery
  assert.equal(announced, 'http://192.168.0.167:8101/logyt');
  assert.equal(netLog.getNetLogUrl(), 'http://192.168.0.167:8101/logyt');
  await tick(); // push
  const push = sent.filter((r) => r.method === 'POST');
  assert.equal(push.length, 1);
  const lines = push[0].body.split('\n');
  assert.ok(
    lines.some((l) => l.startsWith('[console.info] [ytaf] web app log started'))
  );
  assert.ok(lines.includes('[console.info] [ytaf appearance] logo=hidden'));
  assert.ok(lines.includes('[console.error] boom'));
  assert.ok(lines.some((l) => l.startsWith('[uncaught] Error: bad')));
});

test('nothing is queued while the switch is off', async () => {
  sent.length = 0;
  configWrite('enableNetworkLog', false);
  window.console.info('hidden line');
  await tick();
  assert.equal(sent.length, 0);
  configWrite('enableNetworkLog', true);
});

test('a TV without the log server is left alone after a few tries', async () => {
  server = () => ({ status: 0, text: '' });
  sent.length = 0;
  window.console.info('line');
  for (let i = 0; i < 12; i++) await tick();
  const before = sent.length;
  assert.ok(before > 0 && before <= 8, `tried ${before} times`);
  for (let i = 0; i < 10; i++) await tick();
  assert.equal(sent.length, before, 'paused after giving up');
});
