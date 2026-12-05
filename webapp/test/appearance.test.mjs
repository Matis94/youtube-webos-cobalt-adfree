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
  assert.match(
    css,
    /html\.ytaf-hide-logo ytlr-logo-entity \{ visibility: hidden !important; \}/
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

test('OLED CSS paints every foxi69 selector and clears them after', () => {
  const css = appearance.oledCss();
  for (const sel of appearance.OLED_BLACK_SELECTORS) {
    assert.ok(
      css.includes(`html.oled-theme-active ${sel},`) ||
        css.includes(`html.oled-theme-active ${sel} {`),
      sel
    );
    assert.ok(
      css.includes(`html.oled-theme-active ${sel}.ytaf-oled-clear`),
      sel + ' clear'
    );
  }
  assert.ok(
    css.lastIndexOf('ytaf-oled-clear') > css.indexOf('background-color: #000')
  );
  assert.match(
    css,
    /html\.oled-theme-active ytlr-surface-page[^{]*\{ background-color: #000 !important; background-image: none !important; \}/
  );
});

test('generated CSS stays inside the Cobalt subset', () => {
  const css =
    appearance.logoCss() +
    appearance.oledCss() +
    appearance.shelfOpacityCss(40);
  assert.ok(!css.includes('var('), 'no custom properties');
  assert.ok(!css.includes(':not('), 'no :not()');
});

test('shelf opacity is clamped to 0..1', () => {
  assert.match(appearance.shelfOpacityCss(75), /rgba\(0, 0, 0, 0\.75\)/);
  assert.match(appearance.shelfOpacityCss(150), /rgba\(0, 0, 0, 1\)/);
  assert.match(appearance.shelfOpacityCss(-5), /rgba\(0, 0, 0, 0\)/);
  assert.match(appearance.shelfOpacityCss('x'), /rgba\(0, 0, 0, 1\)/);
});

test('preview guard picks painted elements over the middle of the video', () => {
  const rect = (left, top, width, height) => ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height
  });
  const video = { getBoundingClientRect: () => rect(100, 100, 200, 100) }; // centre 200,150
  const over = {
    contains: () => false,
    getBoundingClientRect: () => rect(0, 0, 1920, 1080)
  };
  const beside = {
    contains: () => false,
    getBoundingClientRect: () => rect(500, 0, 100, 100)
  };
  const parent = {
    contains: (el) => el === video,
    getBoundingClientRect: () => rect(0, 0, 1920, 1080)
  };
  assert.deepEqual(
    appearance.coveringElements(video, [over, beside, parent, video]),
    [over]
  );
  const hidden = { getBoundingClientRect: () => rect(0, -1080, 0, 0) };
  assert.deepEqual(appearance.coveringElements(hidden, [over]), []);
});

test('RED is recognised by both webOS key codes', () => {
  assert.ok(appearance.isRedKey({ keyCode: 403 }));
  assert.ok(appearance.isRedKey({ which: 166 }));
  assert.ok(!appearance.isRedKey({ keyCode: 404 }));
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
