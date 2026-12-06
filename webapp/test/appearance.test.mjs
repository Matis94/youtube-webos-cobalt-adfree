import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { installOledBlackTheme } from '../src/oled-black-theme-controller.mjs';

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
globalThis.window = { localStorage: store, addEventListener() {}, dispatchEvent() {} };
globalThis.MutationObserver = class { observe() {} };
const docListeners = {};
globalThis.document = {
  defaultView: window,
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
const { configRead, configWrite } = await import('../src/config.js');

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
  const n = appearance.OLED_KEEP_TRANSPARENT_SELECTORS.length;
  const last = css.trim().split('\n').slice(-n).join('\n');
  for (const sel of appearance.OLED_KEEP_TRANSPARENT_SELECTORS) {
    assert.ok(last.includes(`html.oled-theme-active ${sel}`), sel);
  }
  assert.match(last, /\{ background-color: transparent !important; \}$/);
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
    assert.ok(css.includes(`rgba(0, 0, 0, ${step / 100})`), `${step}`);
  }
});

test('a tile preview keeps the base theme and suspends the extra OLED rules', () => {
  const root = document.documentElement.classList;
  const body = { classList: classList(), className: 'WEB_PAGE_TYPE_BROWSE' };
  const video = { paused: false, ended: false, error: null };
  let videos = [];
  document.body = body;
  document.querySelectorAll = (sel) => (sel === 'video' ? videos : []);
  const oledTheme = installOledBlackTheme({ doc: document, readConfig: configRead });
  appearance.initAppearance(oledTheme);
  configWrite('oledBlackTheme', true);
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
  assert.ok(!root.contains('ytaf-oled-preview-playing'));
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
  assert.ok(root.contains('ytaf-oled-preview-playing'));
  assert.ok(root.contains('ytaf-oled-black'), 'base theme stays on');
  assert.ok(!root.contains('oled-theme-active'), 'suspended over a preview');

  video.paused = true;
  document.dispatchEvent({ type: 'pause', target: { tagName: 'VIDEO' } });
  assert.ok(root.contains('oled-theme-active'), 'back after the preview');

  video.paused = false;
  body.classList.add('WEB_PAGE_TYPE_WATCH');
  document.dispatchEvent({ type: 'playing', target: { tagName: 'VIDEO' } });
  assert.ok(root.contains('oled-theme-active'), 'stays on while watching');

  configWrite('oledBlackTheme', false);
  assert.ok(!root.contains('oled-theme-active'), 'off');
  body.classList.remove('WEB_PAGE_TYPE_WATCH');
  video.paused = true;
  document.dispatchEvent({ type: 'pause', target: { tagName: 'VIDEO' } });
});

test('grey panels: large and opaque YouTube greys only', () => {
  const { isGreySurface } = appearance;
  assert.ok(
    isGreySurface(600, 1080, 'rgb(24, 24, 24)', 1920, 1080),
    'settings panel'
  );
  assert.ok(
    isGreySurface(1920, 400, 'rgb(15, 15, 15)', 1920, 1080),
    'channel strip'
  );
  assert.ok(!isGreySurface(400, 225, 'rgb(33, 33, 33)', 1920, 1080), 'a tile');
  assert.ok(
    !isGreySurface(1920, 90, 'rgb(33, 33, 33)', 1920, 1080),
    'a thin bar'
  );
  assert.ok(
    !isGreySurface(1920, 1080, 'rgba(15, 15, 15, 0.8)', 1920, 1080),
    'a translucent scrim'
  );
  assert.ok(
    !isGreySurface(1920, 1080, 'rgb(0, 0, 0)', 1920, 1080),
    'already black'
  );
  assert.ok(
    !isGreySurface(1920, 1080, 'rgb(255, 255, 255)', 1920, 1080),
    'not a grey'
  );
  assert.ok(isGreySurface(1920, 600, 'rgb(18, 18, 18)', 1920, 1080), 'other dark grey');
  assert.ok(!isGreySurface(1920, 600, 'rgba(33, 33, 33, 0.95)', 1920, 1080), 'translucent: a scrim');
  assert.ok(!isGreySurface(1920, 600, 'rgb(62, 166, 255)', 1920, 1080), 'a colour');
  assert.ok(!isGreySurface(1920, 600, 'rgb(96, 96, 96)', 1920, 1080), 'light grey');
});

test('grey scan marks panels inside ytlr-app while OLED-Care is on', () => {
  const make = (w, h, bg, cls = '') => ({
    offsetWidth: w,
    offsetHeight: h,
    tagName: 'DIV',
    className: cls,
    classList: classList(),
    bg
  });
  const panel = make(640, 1080, 'rgb(24, 24, 24)', 'pljBzd');
  const tile = make(400, 225, 'rgb(33, 33, 33)', 'tile');
  const clear = make(1920, 1080, 'rgba(0, 0, 0, 0)', 'page');
  const app = { getElementsByTagName: () => [panel, tile, clear] };
  const savedQS = document.querySelector;
  document.querySelector = (sel) => (sel === 'ytlr-app' ? app : null);
  window.getComputedStyle = (el) => ({ backgroundColor: el.bg });
  window.innerWidth = 1920;
  window.innerHeight = 1080;
  const root = document.documentElement.classList;
  root.remove('oled-theme-active');
  assert.equal(appearance.scanGreySurfaces(), 0, 'nothing with OLED-Care off');
  root.add('oled-theme-active');
  assert.equal(appearance.scanGreySurfaces(), 1);
  assert.ok(panel.classList.contains('ytaf-oled-grey'));
  assert.ok(!tile.classList.contains('ytaf-oled-grey'));
  assert.ok(!clear.classList.contains('ytaf-oled-grey'));
  root.remove('oled-theme-active');
  document.querySelector = savedQS;
});
