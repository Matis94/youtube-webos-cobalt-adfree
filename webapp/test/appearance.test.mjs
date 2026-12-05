import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

function classList() {
  const set = new Set();
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    contains: (c) => set.has(c),
    toggle() {
      throw new Error('classList.toggle must not be used (Cobalt)');
    },
    values: () => [...set]
  };
}

const store = {};
globalThis.window = { localStorage: store, dispatchEvent() {} };
const docListeners = {};
globalThis.document = {
  documentElement: { classList: classList(), appendChild() {} },
  head: null,
  body: null,
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ style: {}, classList: classList() }),
  addEventListener(type, fn) {
    (docListeners[type] ||= []).push(fn);
  },
  dispatchEvent(evt) {
    (docListeners[evt.type] || []).forEach((fn) => fn(evt));
  }
};
globalThis.CustomEvent = class {
  constructor(type, init) {
    this.type = type;
    this.detail = init.detail;
  }
};

const appearance = await import('../src/appearance.js');
const { configWrite } = await import('../src/config.js');

test('logo CSS covers every variant and the hidden style', () => {
  const css = appearance.logoCss();
  assert.match(
    css,
    /html\.ytaf-logo-default ytlr-logo-entity \{ left: 66\.375rem !important; width: 10\.125rem !important; \}/
  );
  assert.match(
    css,
    /html\.ytaf-logo-premium ytlr-logo-entity ytlr-thumbnail-details \{ background-image: url\("https:\/\/www\.gstatic\.com\/youtube\/img\/branding\/livingroom\/premium\//
  );
  // Hidden: the element, its class and every descendant, visibility and opacity.
  for (const sel of [
    'ytlr-logo-entity',
    'ytlr-logo-entity *',
    '.lJjg6',
    '.lJjg6 *'
  ]) {
    assert.ok(css.includes(`html.ytaf-hide-logo ${sel}`), sel);
  }
  assert.match(
    css,
    /\{ visibility: hidden !important; opacity: 0 !important; \}/
  );
});

test('logo style switches exactly one class on <html>', () => {
  const root = document.documentElement.classList;
  for (const [style, expected] of [
    ['hidden', ['ytaf-hide-logo']],
    ['premium', ['ytaf-logo-premium']],
    ['default', ['ytaf-logo-default']],
    ['toString', ['ytaf-logo-default']]
  ]) {
    configWrite('logoStyle', style);
    appearance.applyLogoStyle();
    assert.deepEqual(
      root
        .values()
        .filter((c) => c.startsWith('ytaf-logo') || c === 'ytaf-hide-logo'),
      expected,
      style
    );
  }
});

test('OLED CSS paints every listed selector black', () => {
  const css = appearance.oledCss();
  for (const sel of appearance.OLED_BLACK_SELECTORS) {
    assert.ok(
      css.includes(`html.oled-theme-active ${sel},`) ||
        css.includes(`html.oled-theme-active ${sel} {`),
      sel
    );
  }
  assert.match(
    css,
    /html\.oled-theme-active ytlr-surface-page[^{]*\{ background-color: #000 !important; background-image: none !important; \}/
  );
});

test('OLED CSS leaves out what would add black on the Cobalt stylesheet', () => {
  const css = appearance.oledCss();
  // No background on Cobalt / already translucent black on Cobalt.
  assert.ok(!css.includes('.DnwJH'));
  assert.ok(!css.includes('.tVp1L'));
  // The fade beside the left menu stays a fade.
  assert.match(
    css,
    /html\.oled-theme-active \.hsdF6b \{ background-color: transparent !important; background-image: linear-gradient\(to left, transparent, #000\) !important; \}/
  );
  assert.ok(!appearance.OLED_BLACK_SELECTORS.includes('.hsdF6b'));
});

test("OLED CSS keeps YouTube's own transparent states, last", () => {
  const css = appearance.oledCss();
  const n = appearance.OLED_KEEP_TRANSPARENT_SELECTORS.length * 2;
  const last = css.trim().split('\n').slice(-n).join('\n');
  for (const sel of appearance.OLED_KEEP_TRANSPARENT_SELECTORS) {
    assert.ok(last.includes(`html.oled-theme-active ${sel}`), sel);
  }
  assert.ok(
    last.includes('body.oled-theme-active.WEB_PAGE_TYPE_WATCH #container')
  );
  assert.match(last, /\{ background-color: transparent !important; \}$/);
});

test('every html-gated rule has a body-gated twin', () => {
  const css = [
    appearance.logoCss(),
    appearance.oledCss(),
    appearance.shelfOpacityCss()
  ].join('\n');
  const all = css.split('\n').filter(Boolean);
  const html = all.filter((l) => l.startsWith('html.'));
  const body = all.filter((l) => l.startsWith('body.'));
  assert.equal(html.length, body.length);
  assert.ok(html.length > 30);
});

test('src/appearance.generated.css is up to date (npm run build regenerates it)', () => {
  const file = readFileSync(
    new URL('../src/appearance.generated.css', import.meta.url),
    'utf8'
  );
  assert.equal(file, appearance.staticCss());
});

test('generated CSS stays inside the Cobalt subset', () => {
  const css = appearance.staticCss();
  assert.ok(!css.includes('var('), 'no custom properties');
  assert.ok(!css.includes(':not('), 'no :not()');
});

test('shelf opacity has one rule pair per menu step', () => {
  const css = appearance.shelfOpacityCss();
  for (const step of appearance.SHELF_OPACITY_STEPS) {
    assert.ok(
      css.includes(`html.oled-theme-active.ytaf-shelf-${step} .Jx9xPc`),
      `${step}`
    );
    assert.ok(
      css.includes(`body.oled-theme-active.ytaf-shelf-${step} .Jx9xPc`),
      `${step}`
    );
    assert.ok(css.includes(`rgba(0, 0, 0, ${step / 100})`), `${step}`);
  }
});

test('OLED-Care is suspended exactly while a video plays on a browse page', () => {
  const root = document.documentElement.classList;
  const body = { classList: classList() };
  const video = { paused: false, ended: false, error: null };
  let videos = [];
  document.body = body;
  document.querySelectorAll = (sel) => (sel === 'video' ? videos : []);
  appearance.initAppearance();
  configWrite('enableOledCareMode', true);
  assert.ok(root.contains('oled-theme-active'), 'on, nothing playing');

  // YouTube's parked player (top = -innerHeight) playing: not a preview.
  globalThis.window.innerHeight = 1080;
  globalThis.window.innerWidth = 1920;
  video.getBoundingClientRect = () => ({
    top: -1080,
    bottom: 0,
    left: 0,
    right: 1920,
    width: 1920,
    height: 1080
  });
  videos = [video];
  document.dispatchEvent({ type: 'playing', target: { tagName: 'VIDEO' } });
  assert.ok(!appearance.isPreviewPlaying());
  assert.ok(
    root.contains('oled-theme-active'),
    'parked player does not suspend'
  );

  video.getBoundingClientRect = () => ({
    top: 0,
    bottom: 1080,
    left: 0,
    right: 1920,
    width: 1920,
    height: 1080
  });
  document.dispatchEvent({ type: 'playing', target: { tagName: 'VIDEO' } });
  assert.ok(appearance.isPreviewPlaying());
  assert.ok(!root.contains('oled-theme-active'), 'suspended over a preview');

  video.paused = true;
  document.dispatchEvent({ type: 'pause', target: { tagName: 'VIDEO' } });
  assert.ok(root.contains('oled-theme-active'), 'back after the preview');

  video.paused = false;
  body.classList.add('WEB_PAGE_TYPE_WATCH');
  document.dispatchEvent({ type: 'playing', target: { tagName: 'VIDEO' } });
  assert.ok(root.contains('oled-theme-active'), 'stays on while watching');

  configWrite('enableOledCareMode', false);
  assert.ok(!root.contains('oled-theme-active'), 'off');
  body.classList.remove('WEB_PAGE_TYPE_WATCH');
  video.paused = true;
  document.dispatchEvent({ type: 'pause', target: { tagName: 'VIDEO' } });
});

test('diagnostics line names what was checked', () => {
  const line = appearance.appearanceDiagnostics();
  for (const key of [
    'logo=',
    'html.hide=',
    'n=',
    'oled=',
    'html.oled=',
    'preview=',
    'styles='
  ]) {
    assert.ok(line.includes(key), key);
  }
});

test('RED is 403 only', () => {
  assert.ok(appearance.isRedKey({ keyCode: 403 }));
  assert.ok(appearance.isRedKey({ which: 403 }));
  assert.ok(!appearance.isRedKey({ keyCode: 404 }));
  // kSbKeyBrowserBack in Starboard: never RED under Cobalt.
  assert.ok(!appearance.isRedKey({ keyCode: 166 }));
});

// The real document key handler from ui.js, menu closed.
function keyHandler(enabled = true) {
  const toggles = [];
  const notes = [];
  let now = 5000;
  let on = false;
  const context = vm.createContext({
    Date: { now: () => now },
    isContainerOpen: () => false,
    menuHasFocus: () => false,
    getDirectionFromEvent: () => null,
    isGreenKey: () => false,
    isRedKey: appearance.isRedKey,
    configRead: (key) =>
      key === 'enableOledBlackOverlayKey' ? enabled : undefined,
    toggleOledBlackout: () => {
      on = !on;
      toggles.push(on);
      return on;
    },
    showNotification: (msg) => notes.push(msg),
    text: (key) => key,
    isSubtitleShortcut: () => false,
    getPlaybackRateShortcut: () => 0,
    closeContainer() {},
    openContainer() {}
  });
  const uiSource = readFileSync(
    new URL('../src/ui.js', import.meta.url),
    'utf8'
  );
  const start = uiSource.indexOf('  const eventHandler = (evt) => {');
  const end = uiSource.indexOf('\n  // Red, Green, Yellow, Blue', start);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(
    'let heldActivationControl = null; let lastRedKeyAt = 0;\n' +
      uiSource.slice(start, end) +
      '\nthis.handle = eventHandler;',
    context
  );
  const press = (type, extra = {}) => {
    let prevented = false;
    const result = context.handle({
      type,
      keyCode: 403,
      repeat: false,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {},
      ...extra
    });
    return { result, prevented };
  };
  return {
    press,
    toggles,
    notes,
    advance: (ms) => {
      now += ms;
    }
  };
}

test('RED toggles the blackout once per press and is swallowed', () => {
  const h = keyHandler();
  assert.deepEqual(h.press('keydown'), { result: false, prevented: true });
  assert.deepEqual(h.press('keyup'), { result: false, prevented: true });
  h.press('keydown'); // Cobalt repeat without evt.repeat, inside 350 ms
  assert.deepEqual(h.toggles, [true]);
  h.advance(400);
  h.press('keydown');
  assert.deepEqual(h.toggles, [true, false]);
  assert.deepEqual(h.notes, ['oledBlackOverlayOn', 'oledBlackOverlayOff']);
});

test('RED passes through to YouTube when the shortcut is off', () => {
  const h = keyHandler(false);
  assert.deepEqual(h.press('keydown'), { result: true, prevented: false });
  assert.deepEqual(h.toggles, []);
});
