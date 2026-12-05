/**
 * Appearance options ported from foxi69/youtube-webos (YouTube Foxtended):
 *
 *   - YouTube Logo: Default, Premium or Hidden wordmark (logo-style.js there)
 *   - OLED-Care Mode: a true-black UI (applyOledMode / initGlobalStyles)
 *   - Video shelf opacity under OLED-Care Mode (syncOledShelfOpacity)
 *   - UI Brightness: dims YouTube's browse UI, never the video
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
 *   - Every rule lives in adblockMain.css (src/appearance.generated.css):
 *     Cobalt ignores <style> elements created by script (see Gates).
 *   - No CSS custom properties (YouTube's Cobalt stylesheet has none either)
 *     and no classList.toggle(x, force).
 *   - Previews: foxi69 finds what covers a tile preview with
 *     document.elementsFromPoint, which Cobalt does not offer, and YouTube
 *     moves the preview player with a transform. Instead, OLED-Care is
 *     suspended while a video plays on a browse page: YouTube's own look,
 *     which shows previews today, is back for exactly that long.
 */
import { configRead } from './config.js';
import { subtitleCss } from './subtitles-core.mjs';
import { OLED_GRADIENTS } from './oled-gradients.mjs';

const ROOT = () => document.documentElement;

function setClass(el, cls, on) {
  if (!el || !el.classList) return;
  if (on) el.classList.add(cls);
  else el.classList.remove(cls);
}

// One rule per selector: in CSS, a selector a browser cannot read drops the
// whole rule it is listed in, and Cobalt reads only a subset.
export function eachRule(selectors, body) {
  return selectors.map((sel) => `${sel} { ${body} }`).join('\n');
}

// --- Gates ------------------------------------------------------------------
//
// Every rule is gated by a class on <html> (YouTube rewrites body.className
// as it navigates) and lives in src/appearance.generated.css, which goes
// into adblockMain.css. On a TV (log of 2026-12-05) Cobalt applied rules
// from that file, html- or body-gated, and none from <style> elements
// created by script, however they were filled; inline styles work too.

function gated(cls, selectors) {
  return selectors.map((sel) => `html.${cls} ${sel}`);
}

function setGate(cls, on) {
  setClass(ROOT(), cls, on);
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
    // YouTube's fades into grey (channel page backdrop under the uploads,
    // .Vdm04::before/::after), the same fades into black.
    // Twice: without !important too (higher specificity wins anyway), in
    // case the engine drops !important on ::before/::after.
    ...OLED_GRADIENTS.map(([selectors, image]) =>
      eachRule(oled(selectors), `background-image: ${image};`)
    ),
    ...OLED_GRADIENTS.map(([selectors, image]) =>
      eachRule(oled(selectors), `background-image: ${image} !important;`)
    ),
    eachRule(oled(['.ytLrGuideResponseGradient']), 'display: none !important;'),
    eachRule(oled(['.iha0pc']), 'color: #000 !important;'),
    // The frame around the small player (settings open): YouTube's white
    // border stays; its inset shadow in grey #0f0f0f (the corners) is drawn
    // black, at the thickness YouTube gave it (marked by the scan).
    eachRule(oled([`ytlr-player-focus-ring.${RING_CLASS}-s`]), 'box-shadow: inset 0 0 0 0.1875rem #000 !important;'),
    eachRule(oled([`ytlr-player-focus-ring.${RING_CLASS}-l`]), 'box-shadow: inset 0 0 0 0.5rem #000 !important;'),
    // The small player's backdrop, black at once (it is grey only while the
    // player is small; the video's punch-out clears it where the video is).
    eachRule(oled(['.WEB_PAGE_TYPE_WATCH ytlr-player-container']), 'background-color: #000 !important;'),
    eachRule(
      gated(`${OLED_CLASS}.${OLED_TRANSPARENT_SHELF_CLASS}`, [
        '.UGcxnc .dxLAmd',
        '.UGcxnc .Dc2Zic .JkDfAc'
      ]),
      'background-color: transparent !important;'
    ),
    eachRule(oled([`.${GREY_CLASS}`]), 'background-color: #000 !important;'),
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
  if (on) queueGreyScan(0);
}

// --- YouTube's other grey surfaces --------------------------------------------
//
// The list above covers the pages foxi69 styled. Panels it does not name
// (the settings beside the shrunken player, the lower part of a channel
// page...) are found on the page instead: large, opaque surfaces whose
// computed background is one of YouTube's dark greys get GREY_CLASS, which
// OLED-Care paints black. Opaque and large only, so the black covers exactly
// what the grey already covered, and tiles and focus highlights are left
// alone. Looked for when OLED-Care turns on, on page changes and shortly
// after key presses; each new kind is logged so it can join the list.

const GREY_CLASS = 'ytaf-oled-grey';
const RING_CLASS = 'ytaf-ring-black';
export const YOUTUBE_GREYS = [
  'rgb(15, 15, 15)',
  'rgb(24, 24, 24)',
  'rgb(33, 33, 33)',
  'rgb(39, 39, 39)',
  'rgb(40, 40, 40)'
];
const MIN_WIDTH_SHARE = 0.25;
const MIN_AREA_SHARE = 0.1;
const GREY_SCAN_DELAY_MS = 200;
const GREY_SCAN_FOLLOW_UP_MS = 900;
const GREY_SCAN_MIN_GAP_MS = 400;

export function isGreySurface(
  width,
  height,
  background,
  viewWidth,
  viewHeight
) {
  if (!(width > 0 && height > 0)) return false;
  if (width < viewWidth * MIN_WIDTH_SHARE) return false;
  if (width * height < viewWidth * viewHeight * MIN_AREA_SHARE) return false;
  if (YOUTUBE_GREYS.indexOf(background) !== -1) return true;
  return isDarkNeutralGrey(background);
}

/**
 * Any dark neutral grey YouTube may use (r = g = b within 3, 10..48), opaque
 * only: a translucent one is a scrim over a picture (a channel banner, the
 * video), and black there would hide it.
 */
export function isDarkNeutralGrey(background) {
  const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(String(background));
  if (!m) return false;
  const r = Number(m[1]);
  const g = Number(m[2]);
  const b = Number(m[3]);
  const a = m[4] === undefined ? 1 : Number(m[4]);
  if (a < 1) return false;
  if (Math.max(r, g, b) - Math.min(r, g, b) > 3) return false;
  return r >= 10 && r <= 48;
}

// --- Large backgrounds report (log) -------------------------------------------
//
// For panels OLED-Care still leaves grey: each large element with a visible
// background colour or a background image (its ::before/::after too, where
// the engine reports them), once per kind, on page changes.
const loggedBackgrounds = {};
let lastBackgroundLogAt = 0;
let loggedBackgroundCount = 0;

function pseudoImage(el, which) {
  try {
    const style = window.getComputedStyle(el, which);
    const image = style && style.backgroundImage;
    return image && image !== 'none' ? image : '';
  } catch (err) {
    return '';
  }
}

export function logLargeBackgrounds(reason) {
  const app = document.querySelector('ytlr-app') || document.body;
  if (!app || !app.getElementsByTagName || loggedBackgroundCount > 80) return 0;
  const vw = window.innerWidth || 1920;
  const vh = window.innerHeight || 1080;
  const all = app.getElementsByTagName('*');
  let found = 0;
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (!(w >= vw * 0.4 && h >= vh * 0.15)) continue;
    const bg = computed(el, 'backgroundColor') || '';
    const image = computed(el, 'backgroundImage') || 'none';
    const before = pseudoImage(el, '::before');
    const after = pseudoImage(el, '::after');
    const plainBg = bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent' || bg === 'rgb(0, 0, 0)';
    if (plainBg && image === 'none' && !before && !after) continue;
    const kind = `${String(el.tagName).toLowerCase()}.${ownClasses(el)}`;
    const line = `${kind} ${w}x${h} bg=${bg}` +
      (image !== 'none' ? ` img=${image.slice(0, 90)}` : '') +
      (before ? ` ::before=${before.slice(0, 90)}` : '') +
      (after ? ` ::after=${after.slice(0, 90)}` : '');
    if (loggedBackgrounds[line]) continue;
    loggedBackgrounds[line] = true;
    loggedBackgroundCount += 1;
    found += 1;
    console.info(`[ytaf appearance] big bg (${reason}): ${line}`);
    if (found >= 12) break;
  }
  return found;
}

const loggedGreyKinds = {};
let greyScanTimer = null;
let lastGreyScanAt = 0;

function ownClasses(el) {
  return String(el.className || '')
    .split(' ')
    .filter((c) => c && c !== GREY_CLASS)
    .join('.');
}

/** The small player's frame: its grey inset shadow, by thickness. */
export function markFocusRings() {
  const rings = document.getElementsByTagName
    ? document.getElementsByTagName('ytlr-player-focus-ring')
    : [];
  let marked = 0;
  for (let i = 0; i < rings.length; i++) {
    const shadow = String((rings[i].style && rings[i].style.boxShadow) || '');
    const grey = shadow.indexOf('15, 15, 15') !== -1 || shadow.toLowerCase().indexOf('#0f0f0f') !== -1;
    const size = !grey ? '' : shadow.indexOf('0.5rem') !== -1 ? 'l' : 's';
    for (const s of ['s', 'l']) {
      if (s === size) rings[i].classList.add(`${RING_CLASS}-${s}`);
      else rings[i].classList.remove(`${RING_CLASS}-${s}`);
    }
    if (size) marked += 1;
  }
  return marked;
}

export function scanGreySurfaces() {
  if (!ROOT().classList.contains(OLED_CLASS)) return 0;
  try {
    markFocusRings();
  } catch (err) {
    // the frame stays as YouTube draws it
  }
  const app = document.querySelector('ytlr-app') || document.body;
  if (!app || !app.getElementsByTagName) return 0;
  const vw = window.innerWidth || 1920;
  const vh = window.innerHeight || 1080;
  const all = app.getElementsByTagName('*');
  let marked = 0;
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el.classList.contains(GREY_CLASS)) continue;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (!(w >= vw * MIN_WIDTH_SHARE)) continue;
    const bg = computed(el, 'backgroundColor');
    if (!isGreySurface(w, h, bg, vw, vh)) continue;
    el.classList.add(GREY_CLASS);
    marked += 1;
    const kind = `${String(el.tagName).toLowerCase()}.${ownClasses(el)}`;
    if (!loggedGreyKinds[kind]) {
      loggedGreyKinds[kind] = true;
      console.info(`[ytaf appearance] oled auto: ${kind} ${w}x${h} ${bg}`);
    }
  }
  return marked;
}

function clearGreySurfaces() {
  const marked = document.querySelectorAll(`.${GREY_CLASS}`);
  for (let i = 0; i < marked.length; i++)
    marked[i].classList.remove(GREY_CLASS);
}

function queueGreyScan(delay = GREY_SCAN_DELAY_MS) {
  if (!isOledCareEnabled() || greyScanTimer) return;
  const wait = Math.max(
    delay,
    lastGreyScanAt + GREY_SCAN_MIN_GAP_MS - Date.now()
  );
  greyScanTimer = setTimeout(() => {
    greyScanTimer = null;
    lastGreyScanAt = Date.now();
    try {
      scanGreySurfaces();
    } catch (err) {
      console.warn('[ytaf appearance] grey scan failed', err);
    }
  }, wait);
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
  if (suspended !== !!previewTimer) {
    console.info(
      `[ytaf appearance] ${suspended ? 'preview playing: OLED-Care suspended' : 'OLED-Care back'}`
    );
  }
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

// --- Own UI (notifications, overlays) ---------------------------------------

export function ownUiCss() {
  return [
    // Under the settings menu (2147483647) and the notifications (12000).
    `#${DIM_ID} { position: fixed; top: 0; left: 0; width: 100%; height: 100%;` +
      ' background-color: #000; pointer-events: none; z-index: 999; display: none; }',
    '.ytaf-notification-container.oled-care .message { background-color: #000 !important;' +
      ' box-shadow: none !important; color: #cccccc !important; }'
  ].join('\n');
}

/** Colours of the settings menu: true black under OLED-Care Mode. */
export function menuColors() {
  // Version B, see-through: black under OLED-Care, YouTube's dark grey
  // otherwise; a grey highlight marks the row.
  return isOledCareEnabled()
    ? {
        oled: true,
        background: 'rgba(0, 0, 0, 0.94)',
        picker: 'rgba(0, 0, 0, 0.94)',
        tabs: 'rgba(255, 255, 255, 0.04)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        shadow: 'none'
      }
    : {
        oled: false,
        background: 'rgba(24, 24, 24, 0.94)',
        picker: 'rgba(20, 20, 20, 0.95)',
        tabs: 'rgba(255, 255, 255, 0.05)',
        border: '1px solid rgba(255, 255, 255, 0.14)',
        shadow: '0 18px 60px rgba(0, 0, 0, 0.5)'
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
    `preview=${isPreviewPlaying() ? 1 : 0}`
  );
  if (container) parts.push(`bg=${computed(container, 'backgroundColor')}`);
  return parts.join(' ');
}

// Detail for the log page (net-log.js): what each logo element is, its
// classes, inline style and computed visibility/opacity/display, its first
// children; <html>'s classes; every OLED-Care target and its background.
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
  // Every OLED-Care target on the page: how many, and the first one's
  // computed background (rgb(0, 0, 0) with OLED-Care on).
  const targets = OLED_BLACK_SELECTORS.concat(OLED_BLACK_NO_IMAGE_SELECTORS, [
    OLED_SHELF_SELECTOR,
    '.hsdF6b'
  ]);
  const found = [];
  targets.forEach((sel) => {
    const all = document.querySelectorAll(sel);
    if (!all.length) return;
    const bg = computed(all[0], 'backgroundColor');
    const img =
      sel === '.hsdF6b' ? ` img=${computed(all[0], 'backgroundImage')}` : '';
    found.push(`${sel} x${all.length} bg=${bg}${img}`);
  });
  lines.push(
    `oled targets: ${found.length ? found.join(', ') : 'none on this page'}`
  );
  lines.push(
    `oled auto-black panels: ${document.querySelectorAll(`.${GREY_CLASS}`).length}`
  );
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

// --- Static stylesheet ------------------------------------------------------
//
// staticCss() is what scripts/gen-appearance-css.mjs writes to
// src/appearance.generated.css (see Gates).

// --- ::before probe ------------------------------------------------------------
//
// Which ::before rules the engine applies (the channel page's grey fade is a
// ::before of ytlr-surface-page.Vdm04.fB5tAb): a hidden element per variant,
// its ::before background-image read back and logged once.
const PROBE_IMAGE = 'linear-gradient(rgb(1, 2, 3), rgb(4, 5, 6))';
const PROBES = [
  ['plain', 'ytaf-probe-plain', ''],
  ['important', 'ytaf-probe-imp', ' !important'],
  ['gated', 'ytaf-probe-gated', ''],
  ['gated-important', 'ytaf-probe-gimp', ' !important']
];

export function pseudoProbeCss() {
  const lines = PROBES.map(([name, cls, imp]) => {
    const sel = name.startsWith('gated') ? `html.${OLED_CLASS} .${cls}::before` : `.${cls}::before`;
    return `${sel} { content: ""; display: block; background-image: ${PROBE_IMAGE}${imp}; }`;
  });
  return lines.join('\n');
}

function probeOne(classes) {
  const el = document.createElement('div');
  el.className = classes;
  el.style.position = 'absolute';
  el.style.left = '-9999px';
  el.style.width = '10px';
  el.style.height = '10px';
  document.body.appendChild(el);
  let image = '';
  try {
    image = window.getComputedStyle(el, '::before').backgroundImage || '';
  } catch (err) {
    image = 'error';
  }
  document.body.removeChild(el);
  if (image.indexOf('1, 2, 3') !== -1) return 'yes';
  if (image.indexOf('rgba(0, 0, 0') !== -1 || image.indexOf('rgb(0, 0, 0)') !== -1) return 'black';
  if (image.indexOf('15, 15, 15') !== -1) return 'grey';
  return image ? image.slice(0, 30) : 'none';
}

export function runPseudoProbe() {
  if (!document.body) return '';
  const parts = PROBES.map(([name, cls]) => `${name}=${probeOne(cls)}`);
  // The real case: YouTube's grey rule against ours.
  parts.push(`channel=${probeOne('Vdm04 fB5tAb')}`);
  const line = `[ytaf appearance] pseudo probe (oled=${ROOT().classList.contains(OLED_CLASS) ? 1 : 0}): ${parts.join(' ')}`;
  console.info(line);
  return line;
}

// --- Pointer reach (log) ---------------------------------------------------------
//
// Where the Magic Remote pointer gets to, against the window and the page's
// boxes: tells a strip outside the app's surface from a black page element.
export function installPointerReport() {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let changed = false;
  const onMove = (evt) => {
    const x = evt.clientX;
    const y = evt.clientY;
    if (typeof x !== 'number' || typeof y !== 'number') return;
    if (x < minX) { minX = x; changed = true; }
    if (x > maxX) { maxX = x; changed = true; }
    if (y < minY) { minY = y; changed = true; }
    if (y > maxY) { maxY = y; changed = true; }
  };
  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('pointermove', onMove, true);
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el || !el.getBoundingClientRect) return `${sel}=-`;
    const r = el.getBoundingClientRect();
    return `${sel}=${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  };
  setInterval(() => {
    if (!changed) return;
    changed = false;
    console.info(
      `[ytaf pointer] x=${minX}..${maxX} y=${minY}..${maxY} | window=${window.innerWidth}x${window.innerHeight} ` +
        `screen=${window.screen ? window.screen.width + 'x' + window.screen.height : '-'} dpr=${window.devicePixelRatio} | ` +
        [box('html'), box('body'), box('ytlr-app'), box('ytlr-guide-response'), box('.ytLrGuideResponseMask'), box('ytlr-surface-page')].join(' ')
    );
  }, 3000);
}

export function staticCss() {
  return (
    [
      '/* Generated by scripts/gen-appearance-css.mjs from src/appearance.js. Do not edit. */',
      logoCss(),
      oledCss(),
      shelfOpacityCss(),
      ownUiCss(),
      pseudoProbeCss(),
      subtitleCss()
    ].join('\n') + '\n'
  );
}

// --- Start ------------------------------------------------------------------

let started = false;

export function initAppearance() {
  if (started) return;
  started = true;

  applyLogoStyle();
  applyOledMode();
  installPreviewWatch();
  watchPageType(() => {
    syncUiBrightness();
    syncOledClass();
  });
  syncUiBrightness();

  setTimeout(() => logReport('start+8s'), 8000);
  try {
    installPointerReport();
  } catch (err) {
    console.warn('[ytaf pointer] report failed', err);
  }
  setTimeout(() => {
    try {
      runPseudoProbe();
    } catch (err) {
      console.warn('[ytaf appearance] pseudo probe failed', err);
    }
  }, 9000);
  setTimeout(() => logReport('start+30s'), 30000);
  onConfigChange(['logoStyle', 'enableOledCareMode'], (key) =>
    setTimeout(() => logReport(`changed ${key}`), 800)
  );
  watchPageType(() => {
    logReport('page');
    clearGreySurfaces();
    queueGreyScan();
    if (isOledCareEnabled()) {
      setTimeout(() => logLargeBackgrounds('page+2s'), 2000);
      setTimeout(() => logLargeBackgrounds('page+6s'), 6000);
    }
  });
  // Soon after a key (a panel opening), and once more when YouTube's
  // animation has settled.
  document.addEventListener(
    'keydown',
    () => {
      queueGreyScan();
      setTimeout(() => queueGreyScan(0), GREY_SCAN_FOLLOW_UP_MS);
      const now = Date.now();
      if (isOledCareEnabled() && now - lastBackgroundLogAt > 4000) {
        lastBackgroundLogAt = now;
        setTimeout(() => logLargeBackgrounds('key'), 1200);
      }
    },
    true
  );

  onConfigChange(['logoStyle'], applyLogoStyle);
  onConfigChange(['enableOledCareMode'], applyOledMode);
  onConfigChange(['videoShelfOpacity'], () => {
    if (isOledCareEnabled()) syncShelfOpacity();
  });
  onConfigChange(['uiBrightness'], syncUiBrightness);
}
