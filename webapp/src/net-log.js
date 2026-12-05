/**
 * The web app's side of the local-network log page (http://<tv-ip>:8100/logyt,
 * served by cobalt-platform/webos/arm/ytaf_log_server.cc).
 *
 * A gold Cobalt does not log JavaScript's console, so console.log/info/warn/
 * error/debug, uncaught errors and rejected promises are copied here and sent
 * in batches to POST http://127.0.0.1:<port>/logyt/push. Cobalt allows plain
 * http to localhost even in gold builds, and the CSP patch lists
 * http://127.0.0.1:*. Each console method still does what it did.
 *
 * With an older Cobalt that has no log server, the first requests fail and
 * the app stops trying after a few; nothing else changes.
 */
import { configRead } from './config.js';

// 8100..8109 (ytaf_log_server_core.h); 8099 is Nuvio's.
const FIRST_PORT = 8100;
const PORT_COUNT = 10;
const FLUSH_MS = 1000;
const MAX_QUEUE = 2000;
const MAX_BATCH = 300;
const MAX_ARG_LENGTH = 1500;
const GIVE_UP_AFTER = 6;
const RETRY_LATER_MS = 60000;

const state = {
  port: 0,
  pageUrl: '',
  queue: [],
  failures: 0,
  sending: false,
  pausedUntil: 0,
  listeners: []
};

function enabled() {
  try {
    return configRead('enableNetworkLog') !== false;
  } catch (err) {
    return true;
  }
}

function formatArg(arg) {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error)
    return `${arg.name}: ${arg.message}${arg.stack ? `\n${arg.stack}` : ''}`;
  if (arg === undefined) return 'undefined';
  try {
    const text = JSON.stringify(arg);
    return text === undefined ? String(arg) : text;
  } catch (err) {
    return String(arg);
  }
}

export function formatLine(level, args) {
  const parts = [];
  for (let i = 0; i < args.length; i++) {
    let part = formatArg(args[i]);
    if (part.length > MAX_ARG_LENGTH)
      part = `${part.slice(0, MAX_ARG_LENGTH)}…`;
    parts.push(part);
  }
  return `[console.${level}] ${parts.join(' ')}`.replace(/\r?\n/g, '\n    ');
}

function enqueue(line) {
  if (!enabled()) return;
  state.queue.push(line);
  if (state.queue.length > MAX_QUEUE)
    state.queue.splice(0, state.queue.length - MAX_QUEUE);
}

function request(method, url, body, done) {
  let xhr;
  try {
    xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.timeout = 3000;
    if (body !== null) xhr.setRequestHeader('Content-Type', 'text/plain');
    xhr.onload = () => done(xhr.status >= 200 && xhr.status < 300, xhr);
    xhr.onerror = () => done(false, xhr);
    xhr.ontimeout = () => done(false, xhr);
    xhr.send(body);
  } catch (err) {
    done(false, xhr);
  }
}

// Finds the server's port (the first free of 8100..8109) and its address.
function discover(done) {
  let port = FIRST_PORT;
  const next = () => {
    if (port >= FIRST_PORT + PORT_COUNT) {
      done(false);
      return;
    }
    const tryPort = port++;
    request(
      'GET',
      `http://127.0.0.1:${tryPort}/logyt/info`,
      null,
      (ok, xhr) => {
        if (!ok) {
          // The default port answering nothing at all: no server on this build.
          if (tryPort === FIRST_PORT && xhr && xhr.status === 0) {
            done(false);
            return;
          }
          next();
          return;
        }
        state.port = tryPort;
        try {
          const info = JSON.parse(xhr.responseText);
          state.pageUrl =
            (info.urls && info.urls[0]) || `http://<tv-ip>:${tryPort}/logyt`;
        } catch (err) {
          state.pageUrl = `http://<tv-ip>:${tryPort}/logyt`;
        }
        state.listeners.forEach((fn) => fn(state.pageUrl));
        done(true);
      }
    );
  };
  next();
}

function flush() {
  if (state.sending || !enabled() || Date.now() < state.pausedUntil) return;
  if (!state.port) {
    state.sending = true;
    discover((ok) => {
      state.sending = false;
      if (!ok) failed();
    });
    return;
  }
  if (!state.queue.length) return;
  const batch = state.queue.splice(0, MAX_BATCH);
  state.sending = true;
  request(
    'POST',
    `http://127.0.0.1:${state.port}/logyt/push`,
    batch.join('\n'),
    (ok) => {
      state.sending = false;
      if (ok) {
        state.failures = 0;
        return;
      }
      state.queue = batch.concat(state.queue).slice(-MAX_QUEUE);
      state.port = 0;
      failed();
    }
  );
}

function failed() {
  state.failures += 1;
  if (state.failures >= GIVE_UP_AFTER) {
    state.failures = 0;
    state.pausedUntil = Date.now() + RETRY_LATER_MS;
  }
}

/** The log page's address once the server has answered, else ''. */
export function getNetLogUrl() {
  return state.pageUrl;
}

/** Calls fn(url) when the address is known (at once if it already is). */
export function onNetLogUrl(fn) {
  if (state.pageUrl) fn(state.pageUrl);
  else state.listeners.push(fn);
}

/** Adds a line as if it had been logged with console.info. */
export function netLog(...args) {
  enqueue(formatLine('info', args));
}

export function installNetLog() {
  if (typeof window === 'undefined' || window.__ytafNetLogInstalled) return;
  window.__ytafNetLogInstalled = true;

  const target = window.console || {};
  ['log', 'info', 'warn', 'error', 'debug'].forEach((level) => {
    const original = typeof target[level] === 'function' ? target[level] : null;
    target[level] = function (...args) {
      if (original) {
        try {
          original.apply(target, args);
        } catch (err) {
          /* keep logging even if the engine's console throws */
        }
      }
      enqueue(formatLine(level, args));
    };
  });

  window.addEventListener('error', (evt) => {
    const where =
      evt && evt.filename
        ? ` (${evt.filename}:${evt.lineno}:${evt.colno})`
        : '';
    enqueue(
      `[uncaught] ${formatArg((evt && (evt.error || evt.message)) || 'error')}${where}`
    );
  });
  window.addEventListener('unhandledrejection', (evt) => {
    enqueue(`[unhandledrejection] ${formatArg(evt && evt.reason)}`);
  });

  enqueue(`[console.info] [ytaf] web app log started, ${navigator.userAgent}`);
  setInterval(flush, FLUSH_MS);
}
