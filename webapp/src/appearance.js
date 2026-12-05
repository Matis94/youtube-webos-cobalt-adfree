/**
 * Appearance options ported from foxi69/youtube-webos (YouTube Foxtended):
 *
 *   - YouTube Logo: Default, Premium or Hidden wordmark (logo-style.js there)
 *   - OLED-Care Mode: a true-black browse UI (applyOledMode / initGlobalStyles)
 *   - Video shelf opacity under OLED-Care Mode (syncOledShelfOpacity)
 *   - UI Brightness: dims YouTube's browse UI, never the video
 *   - OLED Black Overlay on the RED button (the oled_toggle action)
 *
 * Differences from the original, all because this runs inside Cobalt rather
 * than the webOS Chromium web app:
 *
 *   - Every rule is written into a <style> created from here. The bundled
 *     adblockMain.css is appended by the Cobalt patch only on the page's load
 *     event; a rule in it would miss the first paint of the header.
 *   - No CSS custom properties, no :not() and no classList.toggle(x, force):
 *     Cobalt's CSS and DOM subsets do not reliably support them. Classes are
 *     switched with add()/remove().
 *   - A <style> is replaced, never edited in place, when its text changes.
 *   - foxi69's "Fix Black Tile Previews" looks up what covers a preview with
 *     document.elementsFromPoint, which Cobalt does not offer. Here only the
 *     backgrounds OLED-Care Mode itself painted black can cover a preview, so
 *     exactly those (the ones over the middle of the playing video) give way
 *     while a preview plays: see the preview guard below.
 *
 * The obfuscated class names (.geClSe, .AmQJbe...) are YouTube TV's own.
 * Cobalt loads the same leanback bundle as the webOS web app (the RYD code of
 * both projects uses the same .rznqCe/.Ph2lNb), so foxi69's list applies
 * as is, and goes stale the same way when YouTube renames them.
 */
import { configRead } from './config.js';

const ROOT = () => document.documentElement;

function setClass(el, cls, on) {
  if (!el || !el.classList) return;
  if (on) el.classList.add(cls);
  else el.classList.remove(cls);
}

function writeStyle(id, css) {
  const old = document.getElementById(id);
  if (old && old.parentNode) old.parentNode.removeChild(old);
  if (!css) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
}

function onConfigChange(keys, callback) {
  document.addEventListener('ytaf-config-changed', (evt) => {
    const key = evt && evt.detail && evt.detail.key;
    if (keys.indexOf(key) !== -1) callback(key);
  });
}

// --- Page state (WEB_PAGE_TYPE_* classes on <body>, as YouTube TV sets them) ---

function bodyHas(cls) {
  return !!(document.body && document.body.classList.contains(cls));
}

export function isPlayerPage() {
  return bodyHas('WEB_PAGE_TYPE_WATCH') || bodyHas('WEB_PAGE_TYPE_SHORTS');
}

let pageListeners = [];
let lastPlayerPage = null;
let pageObserver = null;

function watchPageType(callback) {
  pageListeners.push(callback);
  if (pageObserver || typeof MutationObserver === 'undefined') return;
  const start = () => {
    if (!document.body) {
      setTimeout(start, 250);
      return;
    }
    pageObserver = new MutationObserver(() => {
      const now = isPlayerPage();
      if (now === lastPlayerPage) return;
      lastPlayerPage = now;
      pageListeners.forEach((fn) => fn(now));
    });
    pageObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['class']
    });
    lastPlayerPage = isPlayerPage();
    pageListeners.forEach((fn) => fn(lastPlayerPage));
  };
  start();
}

// --- Options (value lists for the settings menu) ---

export const LOGO_STYLES = ['default', 'premium', 'hidden'];
export const SHELF_OPACITY_STEPS = [100, 75, 50, 25, 0];
export const UI_BRIGHTNESS_STEPS = [100, 90, 80, 70, 60, 50, 40];

// --- YouTube Logo ---------------------------------------------------------
//
// YouTube positions the wordmark with an absolute `left` worked out from its
// width, so the image and both values change together. Static !important rules
// gated by a class on <html> survive YouTube repainting the header (after
// "Who's watching", on resume, after a long idle) without an observer.

const LOGO_VARIANTS = {
  default: {
    url: 'https://www.gstatic.com/youtube/img/branding/livingroom/youtube/wordmark/fullcolor_white_57_2x_v2.png',
    left: '66.375rem',
    width: '10.125rem'
  },
  premium: {
    url: 'https://www.gstatic.com/youtube/img/branding/livingroom/premium/wordmark_truncated/fullcolor_white_57_2x_v2.png',
    left: '65.75rem',
    width: '10.75rem'
  }
};
const LOGO_HIDDEN_CLASS = 'ytaf-hide-logo';
const logoVariantClass = (name) => `ytaf-logo-${name}`;

export function logoCss() {
  const rules = Object.keys(LOGO_VARIANTS).map((name) => {
    const v = LOGO_VARIANTS[name];
    const scope = `html.${logoVariantClass(name)} ytlr-logo-entity`;
    return (
      `${scope} { left: ${v.left} !important; width: ${v.width} !important; }\n` +
      `${scope} ytlr-thumbnail-details { background-image: url("${v.url}") !important; }`
    );
  });
  rules.push(
    `html.${LOGO_HIDDEN_CLASS} ytlr-redux-connect-ytlr-logo-entity,\n` +
      `html.${LOGO_HIDDEN_CLASS} ytlr-logo-entity { visibility: hidden !important; }`
  );
  return rules.join('\n');
}

export function applyLogoStyle() {
  const style = configRead('logoStyle');
  const root = ROOT();
  const known = Object.prototype.hasOwnProperty.call(LOGO_VARIANTS, style);
  const variant = style === 'hidden' ? null : known ? style : 'default';
  setClass(root, LOGO_HIDDEN_CLASS, style === 'hidden');
  Object.keys(LOGO_VARIANTS).forEach((name) => {
    setClass(root, logoVariantClass(name), name === variant);
  });
}

// --- OLED-Care Mode ---------------------------------------------------------
//
// foxi69's selector list, unchanged. Gated on <html>: YouTube rewrites
// body.className on every tab change and would wipe a body class.

const OLED_CLASS = 'oled-theme-active';
const OLED_TRANSPARENT_SHELF_CLASS = 'oled-transparent-shelf';
// Given way to while a preview plays (preview guard).
const OLED_CLEAR_CLASS = 'ytaf-oled-clear';

export const OLED_BLACK_SELECTORS = [
  '#container',
  '.ytLrGuideResponseMask',
  '.geClSe',
  '.hsdF6b',
  '.ytLrAnimatedOverlayContainer',
  '.ZghAqf',
  '.RAE3Re .AmQJbe',
  '.tVp1L',
  '.DnwJH',
  '.qRdzpd.stQChb .TYE3Ed',
  '.k82tDb'
];
// Black with no background image as well.
const OLED_BLACK_NO_IMAGE_SELECTORS = ['.p0DeOc', 'ytlr-surface-page'];
// The shelf backdrop: its own rule, alpha from videoShelfOpacity.
const OLED_SHELF_SELECTOR = '.Jx9xPc';

const oled = (sel) => `html.${OLED_CLASS} ${sel}`;

// "The same element, given way to": one more class on its last compound
// selector, so the clearing rule is more specific than the black one.
const cleared = (sel) => `html.${OLED_CLASS} ${sel}.${OLED_CLEAR_CLASS}`;

export function oledCss() {
  const black = OLED_BLACK_SELECTORS.map(oled).join(',\n');
  const blackNoImage = OLED_BLACK_NO_IMAGE_SELECTORS.map(oled).join(',\n');
  const clearList = OLED_BLACK_SELECTORS.concat(OLED_BLACK_NO_IMAGE_SELECTORS, [
    OLED_SHELF_SELECTOR
  ])
    .map(cleared)
    .join(',\n');
  return [
    `${black} { background-color: #000 !important; }`,
    `${blackNoImage} { background-color: #000 !important; background-image: none !important; }`,
    `${oled('.ytLrGuideResponseGradient')} { display: none !important; }`,
    `${oled('.iha0pc')} { color: #000 !important; }`,
    `${oled('ytlr-player-focus-ring')} { border: 0.375rem solid rgb(200, 200, 200) !important; }`,
    `html.${OLED_CLASS}.${OLED_TRANSPARENT_SHELF_CLASS} .UGcxnc .dxLAmd,\n` +
      `html.${OLED_CLASS}.${OLED_TRANSPARENT_SHELF_CLASS} .UGcxnc .Dc2Zic .JkDfAc ` +
      '{ background-color: transparent !important; }',
    // Must stay last: same !important, higher specificity.
    `${clearList} { background-color: transparent !important; background-image: none !important; }`
  ].join('\n');
}

export function shelfOpacityCss(percent) {
  const value = Math.max(0, Math.min(100, Number(percent)));
  const alpha = isNaN(value) ? 1 : value / 100;
  return (
    `${oled(OLED_SHELF_SELECTOR)} { background-color: rgba(0, 0, 0, ${alpha}) !important; }\n` +
    `${cleared(OLED_SHELF_SELECTOR)} { background-color: transparent !important; }`
  );
}

function syncShelfOpacity() {
  const value = Number(configRead('videoShelfOpacity'));
  writeStyle('ytaf-oled-opacity', shelfOpacityCss(value));
  setClass(ROOT(), OLED_TRANSPARENT_SHELF_CLASS, value > 50);
}

export function isOledCareEnabled() {
  return !!configRead('enableOledCareMode');
}

function applyOledMode() {
  const on = isOledCareEnabled();
  setClass(ROOT(), OLED_CLASS, on);
  setClass(
    document.querySelector('.ytaf-notification-container'),
    'oled-care',
    on
  );
  if (on) syncShelfOpacity();
  else setClass(ROOT(), OLED_TRANSPARENT_SHELF_CLASS, false);
  syncPreviewGuard();
}

// --- Preview guard ----------------------------------------------------------
//
// A tile preview is YouTube's one player shown under the browse page, a hole
// punched down to the video plane. A background OLED-Care Mode painted black
// over it hides the picture while the sound plays (NicholasBly/youtube-webos
// #231). While a video plays on a browse page, the painted elements over the
// middle of the video, not containing it, get OLED_CLEAR_CLASS.

const GUARD_TICK_MS = 1000;
let guardTimer = null;
let guarded = [];

function playingVideo() {
  const videos = document.querySelectorAll('video');
  for (let i = 0; i < videos.length; i++) {
    const v = videos[i];
    if (!v.paused && !v.ended && !v.error) return v;
  }
  return null;
}

function guardCandidates() {
  const all = OLED_BLACK_SELECTORS.concat(OLED_BLACK_NO_IMAGE_SELECTORS, [
    OLED_SHELF_SELECTOR
  ]);
  return Array.prototype.slice.call(document.querySelectorAll(all.join(',')));
}

export function coveringElements(video, candidates) {
  const r = video.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return [];
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  return candidates.filter((el) => {
    if (el === video || (el.contains && el.contains(video))) return false;
    const b = el.getBoundingClientRect();
    return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
  });
}

function releaseGuarded() {
  guarded.forEach((el) => setClass(el, OLED_CLEAR_CLASS, false));
  guarded = [];
}

function guardTick() {
  const video = isOledCareEnabled() && !isPlayerPage() ? playingVideo() : null;
  if (!video) {
    stopGuard();
    return;
  }
  const cover = coveringElements(video, guardCandidates());
  guarded.forEach((el) => {
    if (cover.indexOf(el) === -1) setClass(el, OLED_CLEAR_CLASS, false);
  });
  cover.forEach((el) => setClass(el, OLED_CLEAR_CLASS, true));
  guarded = cover;
}

function stopGuard() {
  if (guardTimer) {
    clearInterval(guardTimer);
    guardTimer = null;
  }
  releaseGuarded();
}

function startGuard() {
  guardTick();
  if (guarded.length || playingVideo()) {
    if (!guardTimer) guardTimer = setInterval(guardTick, GUARD_TICK_MS);
  }
}

function syncPreviewGuard() {
  if (isOledCareEnabled() && !isPlayerPage() && playingVideo()) startGuard();
  else stopGuard();
}

function installPreviewGuard() {
  const isVideo = (evt) =>
    evt && evt.target && String(evt.target.tagName).toUpperCase() === 'VIDEO';
  document.addEventListener(
    'playing',
    (evt) => {
      if (isVideo(evt)) syncPreviewGuard();
    },
    true
  );
  ['pause', 'ended', 'emptied', 'error'].forEach((type) => {
    document.addEventListener(
      type,
      (evt) => {
        if (isVideo(evt) && guardTimer) guardTick();
      },
      true
    );
  });
}

// --- UI Brightness ----------------------------------------------------------
//
// A black layer over the browse UI, never on the watch page or Shorts, so the
// video is not dimmed. It lets pointer events through and sits under the
// settings menu and the notifications.

const DIM_ID = 'ytaf-dim-overlay';
let dimOverlay = null;

function syncUiBrightness() {
  const brightness = Number(configRead('uiBrightness')) || 100;
  const on = brightness < 100 && !isPlayerPage();
  if (!on) {
    if (dimOverlay) dimOverlay.style.display = 'none';
    return;
  }
  if (!dimOverlay || !dimOverlay.parentNode) {
    if (!document.body) return;
    dimOverlay = document.createElement('div');
    dimOverlay.id = DIM_ID;
    document.body.appendChild(dimOverlay);
  }
  dimOverlay.style.opacity = String((100 - Math.max(0, brightness)) / 100);
  dimOverlay.style.display = 'block';
}

// --- OLED Black Overlay (RED) ------------------------------------------------

const BLACKOUT_ID = 'ytaf-oled-black-overlay';
const BLACKOUT_CLASS = 'ytaf-oled-blackout';
const KEEP_ALIVE_MS = 30 * 60 * 1000;
let keepAliveTimer = null;

export function isRedKey(evt) {
  const code = evt.keyCode || evt.which || 0;
  return code === 403 || code === 166;
}

export function isOledBlackoutActive() {
  return !!document.getElementById(BLACKOUT_ID);
}

function sendKeepAliveKey() {
  // Keeps YouTube's last-activity time fresh, so "Are you still watching?"
  // does not pause the video under the overlay (foxi69: two Up presses).
  const target = document.body;
  if (!target) return;
  ['keydown', 'keyup'].forEach((type) => {
    let event;
    try {
      event = new KeyboardEvent(type, {
        bubbles: true,
        cancelable: true,
        key: 'ArrowUp',
        code: 'ArrowUp',
        keyCode: 38,
        which: 38
      });
    } catch (err) {
      event = document.createEvent('Event');
      event.initEvent(type, true, true);
    }
    ['keyCode', 'which'].forEach((prop) => {
      try {
        Object.defineProperty(event, prop, {
          configurable: true,
          get: () => 38
        });
      } catch (err) {
        /* read-only on this engine: the constructor value stands */
      }
    });
    target.dispatchEvent(event);
  });
}

/** Ends the blackout. Returns whether it was on. */
export function endOledBlackout() {
  const overlay = document.getElementById(BLACKOUT_ID);
  if (!overlay) return false;
  if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  setClass(ROOT(), BLACKOUT_CLASS, false);
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
  return true;
}

/** Toggles the blackout. Returns true when it is now on. */
export function toggleOledBlackout() {
  if (endOledBlackout()) return false;
  if (!document.body) return false;
  const overlay = document.createElement('div');
  overlay.id = BLACKOUT_ID;
  document.body.appendChild(overlay);
  setClass(ROOT(), BLACKOUT_CLASS, true);
  keepAliveTimer = setInterval(() => {
    sendKeepAliveKey();
    setTimeout(sendKeepAliveKey, 250);
  }, KEEP_ALIVE_MS);
  return true;
}

// --- Own UI (notifications, overlays) ---------------------------------------

function ownUiCss() {
  return [
    // Under the settings menu (2147483647) and the notifications (12000).
    `#${DIM_ID} { position: fixed; top: 0; left: 0; width: 100%; height: 100%;` +
      ' background-color: #000; pointer-events: none; z-index: 999; display: none; }',
    // Above YouTube and SponsorBlock's popups, below the notifications, so the
    // toasts (this feature's own) are read.
    `#${BLACKOUT_ID} { position: fixed; top: 0; left: 0; width: 100%; height: 100%;` +
      ' background-color: #000; z-index: 11000; }',
    // Seek-bar markers carry an inline z-index far above the overlay.
    `html.${BLACKOUT_CLASS} .ytaf-sponsorblock-marker { visibility: hidden !important; }`,
    '.ytaf-notification-container.oled-care .message { background-color: #000 !important;' +
      ' box-shadow: none !important; color: #cccccc !important; }'
  ].join('\n');
}

/** Colours of the settings menu: true black under OLED-Care Mode. */
export function menuColors() {
  return isOledCareEnabled()
    ? { background: '#000000', border: '6px solid #2a8f4c', shadow: 'none' }
    : {
        background: '#05080c',
        border: '6px solid #37ff77',
        shadow: '0 0 0 9999px rgba(0,0,0,0.55)'
      };
}

/** Called after a notification container is created. */
export function syncNotificationOled() {
  setClass(
    document.querySelector('.ytaf-notification-container'),
    'oled-care',
    isOledCareEnabled()
  );
}

// --- Start ------------------------------------------------------------------

let started = false;

export function initAppearance() {
  if (started) return;
  started = true;

  writeStyle('ytaf-logo-style', logoCss());
  writeStyle('ytaf-oled-style', oledCss());
  writeStyle('ytaf-appearance-own-ui', ownUiCss());

  applyLogoStyle();
  applyOledMode();
  installPreviewGuard();
  watchPageType(() => {
    syncUiBrightness();
    syncPreviewGuard();
  });
  syncUiBrightness();

  onConfigChange(['logoStyle'], applyLogoStyle);
  onConfigChange(['enableOledCareMode'], applyOledMode);
  onConfigChange(['videoShelfOpacity'], () => {
    if (isOledCareEnabled()) syncShelfOpacity();
  });
  onConfigChange(['uiBrightness'], syncUiBrightness);
}
