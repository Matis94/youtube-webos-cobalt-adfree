/**
 * Appearance options ported from foxi69/youtube-webos (YouTube Foxtended):
 *
 *   - YouTube Logo: Default, Premium or Hidden wordmark (logo-style.js there)
 *   - OLED-Care Mode: a true-black UI (applyOledMode / initGlobalStyles)
 *   - Video shelf opacity under OLED-Care Mode (syncOledShelfOpacity)
 *   - UI Brightness: dims YouTube's browse UI, never the video
 *   - OLED Black Overlay on the RED button (the oled_toggle action)
 *
 * Checked against the YouTube TV bundle Cobalt is served (all lazy modules,
 * fetched with a webOS Cobalt 23 user agent, 2026-12-05) and against the one
 * the webOS browser is served, which foxi69 tested on. Both use the same
 * obfuscated class names, but the stylesheets differ (CSS variant "L.CO" for
 * Cobalt, "L.W" for the browser), and where the difference changes what black
 * would cover, this file follows the Cobalt one:
 *
 *   - .DnwJH (entity metadata) has no background on Cobalt; the browser
 *     variant gives it #0f0f0f. Painting it would add a black box: left out.
 *   - .tVp1L ("paid promotion" label) is rgba(0,0,0,0.6) on Cobalt, opaque
 *     #060606 in the browser variant. Already black, left translucent.
 *   - .hsdF6b (the fade beside the left menu) is a gradient on Cobalt and a
 *     solid colour in the browser variant. A background colour would turn the
 *     fade solid over the first column of tiles: the gradient is kept, black.
 *   - Where YouTube makes a painted element transparent on purpose (the watch
 *     page's #container, .QyMBZc .geClSe, .XrAkQ.RAE3Re .AmQJbe), it stays
 *     transparent: OLED-Care never paints where YouTube paints nothing.
 *
 * Cobalt-specific mechanics:
 *
 *   - Every rule is written into a <style> created from here. The bundled
 *     adblockMain.css is appended by the Cobalt patch only on the page's load
 *     event; a rule in it would miss the first paint of the header.
 *   - No CSS custom properties (YouTube's Cobalt stylesheet has none either)
 *     and no classList.toggle(x, force). A <style> is replaced, never edited.
 *   - Previews: foxi69 finds what covers a tile preview with
 *     document.elementsFromPoint, which Cobalt does not offer, and YouTube
 *     moves the preview player with a transform. Instead, OLED-Care is
 *     suspended while a video plays on a browse page: YouTube's own look,
 *     which shows previews today, is back for exactly that long.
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

// One rule per selector: in CSS, a selector a browser cannot read drops the
// whole rule it is listed in, and Cobalt reads only a subset.
export function eachRule(selectors, body) {
  return selectors.map((sel) => `${sel} { ${body} }`).join('\n');
}

// --- Gates ------------------------------------------------------------------
//
// Every rule is gated by a class put on both <html> and <body>, and is
// written twice, html.cls … and body.cls …: on a TV (log of 2026-12-05) the
// classes were on <html> and the elements matched, yet no html-gated rule
// from an injected <style> applied, while auto-login.css, body-gated and in
// adblockMain.css, does. YouTube rewrites body.className as it navigates, so
// the body copies are put back whenever <body>'s classes change.
const gates = new Set();

export function gateSelectors(cls, sel) {
  // A selector that starts with a class YouTube puts on <body> itself.
  if (sel.indexOf('.WEB_PAGE_TYPE_') === 0) {
    return [`html.${cls} ${sel}`, `body.${cls}${sel}`];
  }
  return [`html.${cls} ${sel}`, `body.${cls} ${sel}`];
}

function gated(cls, selectors) {
  const out = [];
  selectors.forEach((sel) =>
    gateSelectors(cls, sel).forEach((g) => out.push(g))
  );
  return out;
}

function setGate(cls, on) {
  if (on) gates.add(cls);
  else gates.delete(cls);
  setClass(ROOT(), cls, on);
  setClass(document.body, cls, on);
}

function reapplyBodyGates() {
  const body = document.body;
  if (!body) return;
  gates.forEach((cls) => {
    if (!body.classList.contains(cls)) body.classList.add(cls);
  });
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
      reapplyBodyGates();
      const now = isPlayerPage();
      if (now === lastPlayerPage) return;
      lastPlayerPage = now;
      pageListeners.forEach((fn) => fn(now));
    });
    pageObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['class']
    });
    reapplyBodyGates();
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
    const cls = logoVariantClass(name);
    return (
      eachRule(
        gated(cls, ['ytlr-logo-entity']),
        `left: ${v.left} !important; width: ${v.width} !important;`
      ) +
      '\n' +
      eachRule(
        gated(cls, ['ytlr-logo-entity ytlr-thumbnail-details']),
        `background-image: url("${v.url}") !important;`
      )
    );
  });
  // Hidden: visibility as in foxi69, plus opacity on the element and every
  // descendant. On Cobalt the menu's logo sits on its own compositing layer
  // (.app-quality-root .bYrvBd { transform: translateZ(0) }), and opacity is
  // applied to that layer as a whole.
  const hidden = [];
  ['ytlr-redux-connect-ytlr-logo-entity', 'ytlr-logo-entity', '.lJjg6'].forEach(
    (sel) => hidden.push(sel, `${sel} *`)
  );
  rules.push(
    eachRule(
      gated(LOGO_HIDDEN_CLASS, hidden),
      'visibility: hidden !important; opacity: 0 !important;'
    )
  );
  return rules.join('\n');
}

export function applyLogoStyle() {
  const style = configRead('logoStyle');
  const known = Object.prototype.hasOwnProperty.call(LOGO_VARIANTS, style);
  const variant = style === 'hidden' ? null : known ? style : 'default';
  setGate(LOGO_HIDDEN_CLASS, style === 'hidden');
  Object.keys(LOGO_VARIANTS).forEach((name) => {
    setGate(logoVariantClass(name), name === variant);
  });
}

// --- OLED-Care Mode ---------------------------------------------------------
//
// foxi69's selector list less .tVp1L and .DnwJH (see the top of the file).
// Most replace a #0f0f0f or #181818 YouTube already paints, so the black
// covers nothing that was visible before. Three add black where YouTube has
// none, all by foxi69's design: ytlr-surface-page (the page behind the tiles,
// which hides YouTube's large background image of the focused video),
// .p0DeOc (that image, in the player) and .Jx9xPc (behind the row under the
// player's controls, adjustable with videoShelfOpacity). All three sit
// behind content (tiles and text are their children or later siblings);
// over a preview they are lifted with the rest (see Previews). Gated on
// <html>: YouTube rewrites body.className on every tab change.
//
// What each one is, from YouTube's code:
//   #container           the app's root box (#0f0f0f)
//   .geClSe              the left menu's backdrop (#0f0f0f)
//   .ZghAqf              a player controls state (#0f0f0f)
//   .RAE3Re .AmQJbe      the side panel card on the watch page (#181818)
//   .qRdzpd.stQChb .TYE3Ed  a two-column page's left column (#0f0f0f)
//   .k82tDb              ytlr-player-overlay-autoplay-renderer, "Up next" (#0f0f0f)
//   .p0DeOc              the player's poster layer (#player-container)
//   .iha0pc              the player's fade layer, drawn in currentColor
//   .Jx9xPc              the backdrop under the player's lower controls/row
//   ytlr-surface-page    the page surface (transparent in YouTube's CSS)

const OLED_CLASS = 'oled-theme-active';
const OLED_TRANSPARENT_SHELF_CLASS = 'oled-transparent-shelf';

export const OLED_BLACK_SELECTORS = [
  '#container',
  '.ytLrGuideResponseMask',
  '.geClSe',
  '.ytLrAnimatedOverlayContainer',
  '.ZghAqf',
  '.RAE3Re .AmQJbe',
  '.qRdzpd.stQChb .TYE3Ed',
  '.k82tDb'
];
// Black with no background image as well.
const OLED_BLACK_NO_IMAGE_SELECTORS = ['.p0DeOc', 'ytlr-surface-page'];
// The shelf backdrop: its own rule, alpha from videoShelfOpacity.
const OLED_SHELF_SELECTOR = '.Jx9xPc';

// States in which YouTube itself makes a painted element transparent. Each
// selector is more specific than the black rule it undoes.
export const OLED_KEEP_TRANSPARENT_SELECTORS = [
  '.WEB_PAGE_TYPE_WATCH #container',
  '.app-quality-root .QyMBZc .geClSe',
  '.XrAkQ.RAE3Re .AmQJbe'
];

const oled = (selectors) => gated(OLED_CLASS, selectors);

export function oledCss() {
  return [
    eachRule(oled(OLED_BLACK_SELECTORS), 'background-color: #000 !important;'),
    eachRule(
      oled(OLED_BLACK_NO_IMAGE_SELECTORS),
      'background-color: #000 !important; background-image: none !important;'
    ),
    // The fade beside the left menu: the same gradient, ending in black.
    eachRule(
      oled(['.hsdF6b']),
      'background-color: transparent !important; background-image: linear-gradient(to left, transparent, #000) !important;'
    ),
    eachRule(oled(['.ytLrGuideResponseGradient']), 'display: none !important;'),
    eachRule(oled(['.iha0pc']), 'color: #000 !important;'),
    eachRule(
      oled(['ytlr-player-focus-ring']),
      'border: 0.375rem solid rgb(200, 200, 200) !important;'
    ),
    eachRule(
      gated(`${OLED_CLASS}.${OLED_TRANSPARENT_SHELF_CLASS}`, [
        '.UGcxnc .dxLAmd',
        '.UGcxnc .Dc2Zic .JkDfAc'
      ]),
      'background-color: transparent !important;'
    ),
    // Last: same !important, higher specificity.
    eachRule(
      oled(OLED_KEEP_TRANSPARENT_SELECTORS),
      'background-color: transparent !important;'
    )
  ].join('\n');
}

// The shelf backdrop: one gate class per step of the menu's control, so the
// rules can live in the stylesheet file.
const shelfClass = (percent) => `ytaf-shelf-${percent}`;

export function shelfOpacityCss() {
  return SHELF_OPACITY_STEPS.map((percent) =>
    eachRule(
      gated(`${OLED_CLASS}.${shelfClass(percent)}`, [OLED_SHELF_SELECTOR]),
      `background-color: rgba(0, 0, 0, ${percent / 100}) !important;`
    )
  ).join('\n');
}

function syncShelfOpacity() {
  let value = Number(configRead('videoShelfOpacity'));
  if (SHELF_OPACITY_STEPS.indexOf(value) === -1) value = 100;
  SHELF_OPACITY_STEPS.forEach((percent) =>
    setGate(shelfClass(percent), percent === value)
  );
  setGate(OLED_TRANSPARENT_SHELF_CLASS, value > 50);
}

export function isOledCareEnabled() {
  return !!configRead('enableOledCareMode');
}

function applyOledMode() {
  const on = isOledCareEnabled();
  setClass(
    document.querySelector('.ytaf-notification-container'),
    'oled-care',
    on
  );
  if (on) syncShelfOpacity();
  else setGate(OLED_TRANSPARENT_SHELF_CLASS, false);
  syncOledClass();
}

// --- Previews ---------------------------------------------------------------
//
// A tile preview is YouTube's one player shown under the browse page, a hole
// punched down to the video plane, scaled onto the tile with a transform
// (#player-container > .aeeFdf). Black backgrounds over it hide the picture
// while the sound plays (NicholasBly/youtube-webos#231). While a video plays
// on a browse page, html.oled-theme-active is taken off, so YouTube's own
// stylesheet, under which previews show, is in force for that long.

const PREVIEW_RECHECK_MS = 2000;
let previewTimer = null;

function playingVideo() {
  const videos = document.querySelectorAll('video');
  for (let i = 0; i < videos.length; i++) {
    const v = videos[i];
    if (!v.paused && !v.ended && !v.error) return v;
  }
  return null;
}

// On screen: YouTube parks its player at top = -innerHeight when it is not in
// use, and on Cobalt that player can report playing while parked there.
function onScreen(video) {
  if (!video.getBoundingClientRect) return true;
  const r = video.getBoundingClientRect();
  const h = window.innerHeight || 1080;
  const w = window.innerWidth || 1920;
  return (
    r.width > 0 &&
    r.height > 0 &&
    r.bottom > 0 &&
    r.top < h &&
    r.right > 0 &&
    r.left < w
  );
}

export function isPreviewPlaying() {
  if (isPlayerPage()) return false;
  const video = playingVideo();
  return !!video && onScreen(video);
}

function syncOledClass() {
  const suspended = isOledCareEnabled() && isPreviewPlaying();
  setGate(OLED_CLASS, isOledCareEnabled() && !suspended);
  // A video can be taken out of the page while playing, with no pause event:
  // looked at again every few seconds while suspended.
  if (suspended && !previewTimer) {
    previewTimer = setInterval(syncOledClass, PREVIEW_RECHECK_MS);
  } else if (!suspended && previewTimer) {
    clearInterval(previewTimer);
    previewTimer = null;
  }
}

function installPreviewWatch() {
  const isVideo = (evt) =>
    evt && evt.target && String(evt.target.tagName).toUpperCase() === 'VIDEO';
  ['playing', 'pause', 'ended', 'emptied', 'error'].forEach((type) => {
    document.addEventListener(
      type,
      (evt) => {
        if (isVideo(evt) && isOledCareEnabled()) syncOledClass();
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
  // 403 only: 166 is kSbKeyBrowserBack in Starboard (foxi69's alternate
  // red code from webOS browser remotes would catch Back under Cobalt).
  return code === 403;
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
  setGate(BLACKOUT_CLASS, false);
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
  setGate(BLACKOUT_CLASS, true);
  keepAliveTimer = setInterval(() => {
    sendKeepAliveKey();
    setTimeout(sendKeepAliveKey, 250);
  }, KEEP_ALIVE_MS);
  return true;
}

// --- Own UI (notifications, overlays) ---------------------------------------

export function ownUiCss() {
  return [
    // Under the settings menu (2147483647) and the notifications (12000).
    `#${DIM_ID} { position: fixed; top: 0; left: 0; width: 100%; height: 100%;` +
      ' background-color: #000; pointer-events: none; z-index: 999; display: none; }',
    // Above YouTube and SponsorBlock's popups, below the notifications, so the
    // toasts (this feature's own) are read.
    `#${BLACKOUT_ID} { position: fixed; top: 0; left: 0; width: 100%; height: 100%;` +
      ' background-color: #000; z-index: 11000; }',
    // Seek-bar markers carry an inline z-index far above the overlay.
    eachRule(
      gated(BLACKOUT_CLASS, ['.ytaf-sponsorblock-marker']),
      'visibility: hidden !important;'
    ),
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

// --- Diagnostics ------------------------------------------------------------
//
// One line describing what the page shows, for the toast after a change in
// the menu and for the console: whether the classes are on <html>, how many
// logo elements there are and their computed visibility/opacity, and the
// computed background of the app's root box.

function computed(el, prop) {
  try {
    return window.getComputedStyle(el)[prop];
  } catch (err) {
    return '?';
  }
}

export function appearanceDiagnostics() {
  const root = ROOT();
  const logos = document.querySelectorAll('ytlr-logo-entity');
  const first = logos[0];
  const container = document.getElementById('container');
  const parts = [
    `logo=${configRead('logoStyle')}`,
    `html.hide=${root.classList.contains(LOGO_HIDDEN_CLASS) ? 1 : 0}`,
    `n=${logos.length}`
  ];
  if (first) {
    parts.push(
      `vis=${computed(first, 'visibility')}`,
      `op=${computed(first, 'opacity')}`
    );
  }
  parts.push(
    `oled=${isOledCareEnabled() ? 1 : 0}`,
    `html.oled=${root.classList.contains(OLED_CLASS) ? 1 : 0}`,
    `preview=${isPreviewPlaying() ? 1 : 0}`,
    `styles=${['ytaf-logo-style', 'ytaf-oled-style'].filter((id) => document.getElementById(id)).length}`
  );
  if (container) parts.push(`bg=${computed(container, 'backgroundColor')}`);
  return parts.join(' ');
}

// Detail for the log page (net-log.js): what each logo element is, its
// classes, inline style and computed visibility/opacity/display, its first
// children; <html>'s classes; the styles we injected and their rule counts.
function describe(el) {
  const kids = [];
  for (let i = 0; i < el.children.length && i < 3; i++) {
    const c = el.children[i];
    kids.push(`${String(c.tagName).toLowerCase()}.${c.className || ''}`);
  }
  return (
    `<${String(el.tagName).toLowerCase()} class="${el.className || ''}" ` +
    `style="${(el.getAttribute && el.getAttribute('style')) || ''}"> ` +
    `vis=${computed(el, 'visibility')} op=${computed(el, 'opacity')} ` +
    `display=${computed(el, 'display')} kids=[${kids.join(', ')}]`
  );
}

export function appearanceDomReport() {
  const lines = [
    `html.class="${ROOT().className}"`,
    `body.class="${document.body ? document.body.className : ''}"`
  ];
  const logos = document.querySelectorAll('ytlr-logo-entity');
  lines.push(
    `ytlr-logo-entity x${logos.length}, .lJjg6 x${document.querySelectorAll('.lJjg6').length}`
  );
  for (let i = 0; i < logos.length && i < 3; i++)
    lines.push(`logo[${i}] ${describe(logos[i])}`);
  [
    'ytaf-logo-style',
    'ytaf-oled-style',
    'ytaf-shelf-style',
    'ytaf-appearance-own-ui'
  ].forEach((id) => {
    const el = document.getElementById(id);
    let rules = '?';
    try {
      rules =
        el && el.sheet && el.sheet.cssRules ? el.sheet.cssRules.length : '?';
    } catch (err) {
      rules = 'n/a';
    }
    lines.push(
      `style#${id} ${el ? `present, ${el.parentNode && el.parentNode.tagName} rules=${rules}` : 'MISSING'}`
    );
  });
  const container = document.getElementById('container');
  if (container)
    lines.push(`#container bg=${computed(container, 'backgroundColor')}`);
  const surface = document.querySelector('ytlr-surface-page');
  if (surface)
    lines.push(`ytlr-surface-page bg=${computed(surface, 'backgroundColor')}`);
  return lines.join(' | ');
}

let lastReportAt = 0;
function logReport(reason) {
  const now = Date.now();
  if (reason === 'page' && now - lastReportAt < 5000) return;
  lastReportAt = now;
  try {
    console.info(`[ytaf appearance] ${reason}: ${appearanceDiagnostics()}`);
    console.info(`[ytaf appearance] dom: ${appearanceDomReport()}`);
  } catch (err) {
    console.warn('[ytaf appearance] report failed', err);
  }
}

// --- Static stylesheet and probes ---------------------------------------------
//
// staticCss() is what scripts/gen-appearance-css.mjs writes to
// src/appearance.generated.css, which goes into adblockMain.css, the file
// Cobalt is known to apply (see Gates). The same rules are also injected as
// <style> elements; whichever Cobalt applies, wins.
//
// The probes tell, in the log, which of the ways to style a page this Cobalt
// applies: rules in adblockMain.css, html- and body-gated; <style> elements
// filled before or after insertion or with a text node; an inline style.

const PROBE_ON = 'ytaf-probe-on';
export function probeCss() {
  return [
    '.ytaf-probe-file { opacity: 0.31 !important; }',
    `html.${PROBE_ON} .ytaf-probe-file-html { opacity: 0.32 !important; }`,
    `body.${PROBE_ON} .ytaf-probe-file-body { opacity: 0.33 !important; }`
  ].join('\n');
}

export function staticCss() {
  return (
    [
      '/* Generated by scripts/gen-appearance-css.mjs from src/appearance.js. Do not edit. */',
      logoCss(),
      oledCss(),
      shelfOpacityCss(),
      ownUiCss(),
      probeCss()
    ].join('\n') + '\n'
  );
}

function runCssProbes() {
  if (!document.body) return;
  const box = document.createElement('div');
  box.style.position = 'fixed';
  box.style.left = '-50px';
  box.style.top = '-50px';
  box.style.width = '10px';
  box.style.height = '10px';
  document.body.appendChild(box);
  setClass(ROOT(), PROBE_ON, true);
  setClass(document.body, PROBE_ON, true);
  const probe = (cls) => {
    const el = document.createElement('div');
    el.className = cls;
    box.appendChild(el);
    return el;
  };
  const results = [];
  const check = (name, el, expected) => {
    const op = computed(el, 'opacity');
    results.push(
      `${name}=${Math.abs(Number(op) - expected) < 0.005 ? 'yes' : `no(${op})`}`
    );
  };
  const files = [
    ['file', probe('ytaf-probe-file'), 0.31],
    ['file-html', probe('ytaf-probe-file-html'), 0.32],
    ['file-body', probe('ytaf-probe-file-body'), 0.33]
  ];
  // <style> filled before insertion (what writeStyle does).
  const s1 = document.createElement('style');
  s1.textContent = '.ytaf-probe-dyn1 { opacity: 0.41 !important; }';
  (document.head || document.documentElement).appendChild(s1);
  // <style> filled after insertion.
  const s2 = document.createElement('style');
  (document.head || document.documentElement).appendChild(s2);
  s2.textContent = '.ytaf-probe-dyn2 { opacity: 0.42 !important; }';
  // <style> with a text node.
  const s3 = document.createElement('style');
  s3.appendChild(
    document.createTextNode('.ytaf-probe-dyn3 { opacity: 0.43 !important; }')
  );
  (document.head || document.documentElement).appendChild(s3);
  // Gated rules in an injected <style>.
  const s4 = document.createElement('style');
  s4.textContent =
    `html.${PROBE_ON} .ytaf-probe-dyn-html { opacity: 0.44 !important; }\n` +
    `body.${PROBE_ON} .ytaf-probe-dyn-body { opacity: 0.45 !important; }`;
  (document.head || document.documentElement).appendChild(s4);
  // <style> in <body>.
  const s5 = document.createElement('style');
  s5.textContent = '.ytaf-probe-dyn5 { opacity: 0.46 !important; }';
  document.body.appendChild(s5);
  const inline = probe('');
  inline.style.opacity = '0.51';
  const dyn = [
    ['style-before', probe('ytaf-probe-dyn1'), 0.41],
    ['style-after', probe('ytaf-probe-dyn2'), 0.42],
    ['style-textnode', probe('ytaf-probe-dyn3'), 0.43],
    ['style-html', probe('ytaf-probe-dyn-html'), 0.44],
    ['style-body', probe('ytaf-probe-dyn-body'), 0.45],
    ['style-in-body', probe('ytaf-probe-dyn5'), 0.46],
    ['inline', inline, 0.51]
  ];
  // Styles are resolved on the next frames; look after a moment.
  setTimeout(() => {
    files
      .concat(dyn)
      .forEach(([name, el, expected]) => check(name, el, expected));
    let sheets = '?';
    try {
      sheets = document.styleSheets ? document.styleSheets.length : 'none';
    } catch (err) {
      sheets = 'n/a';
    }
    console.info(
      `[ytaf appearance] css probes: ${results.join(' ')} styleSheets=${sheets}`
    );
    [s1, s2, s3, s4, s5, box].forEach(
      (el) => el.parentNode && el.parentNode.removeChild(el)
    );
    setClass(ROOT(), PROBE_ON, false);
    setClass(document.body, PROBE_ON, false);
  }, 1500);
}

// --- Start ------------------------------------------------------------------

let started = false;

export function initAppearance() {
  if (started) return;
  started = true;

  writeStyle('ytaf-logo-style', logoCss());
  writeStyle('ytaf-oled-style', oledCss());
  writeStyle('ytaf-shelf-style', shelfOpacityCss());
  writeStyle('ytaf-appearance-own-ui', ownUiCss());

  applyLogoStyle();
  applyOledMode();
  installPreviewWatch();
  watchPageType(() => {
    syncUiBrightness();
    syncOledClass();
  });
  syncUiBrightness();

  setTimeout(() => logReport('start+8s'), 8000);
  setTimeout(() => {
    try {
      runCssProbes();
    } catch (err) {
      console.warn('[ytaf appearance] css probes failed', err);
    }
  }, 10000);
  setTimeout(() => logReport('start+30s'), 30000);
  onConfigChange(['logoStyle', 'enableOledCareMode'], (key) =>
    setTimeout(() => logReport(`changed ${key}`), 800)
  );
  watchPageType(() => logReport('page'));

  onConfigChange(['logoStyle'], applyLogoStyle);
  onConfigChange(['enableOledCareMode'], applyOledMode);
  onConfigChange(['videoShelfOpacity'], () => {
    if (isOledCareEnabled()) syncShelfOpacity();
  });
  onConfigChange(['uiBrightness'], syncUiBrightness);
}
