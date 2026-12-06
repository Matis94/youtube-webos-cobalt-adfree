/**
 * Subtitles: the parts with no DOM, shared by the preload's JSON.parse hook
 * (adblock-preload.js), the menu and the stylesheet generator.
 *
 * Ported from foxi69/youtube-webos (caption-style.js, subtitle-translate.js):
 *   - Subtitle Position: Default / Higher / Highest (caption windows lifted).
 *   - Subtitle Delay: each event of a json3 ("pb3") track moved.
 *   - Auto-Translate Subtitles: the language added to the player response,
 *     pinned at the top, plus a "<Language> (auto-translated)" track when the
 *     video has none in it (YouTube's timedtext translates with &tlang=).
 *   - Subtitles When a Video Starts: YouTube's choice / Off / Translated, done
 *     in the player response (default track and initial state).
 *
 * New here, from Nuvio (Matis94/nuvio-native-legacy, Nuvio_webOS_2.0.9.3):
 *   - Text colour: White, Light grey (Nuvio's #d9d9d9), Grey, Dark grey, Yellow,
 *     Orange, Red, Light red.
 *   - Outline: Outline = Stremio's soft ring (text.c sombraSuave: 8 shadows
 *     ±2.25 px at 1080p, blurred 2.25 px; Black is #222222), Outline (sharp) =
 *     Nuvio Smart TV's edge (text.c bordaNitida/contornoNitido: the glyph grown
 *     by a 2 px disk at 1080p, no blur, coverage r + 1 - distance; Black is
 *     pure #000000), Outline (bold) = 8 unblurred black copies at 92%
 *     opacity, offset by one sixteenth of the text size with a 2 px minimum.
 *   - Outline colour: Black.
 *   - Background: YouTube's / None / Black 50% / 75% / 100%.
 *   - Opacity: 100% down to 5% in 5% steps (foxi69 Youtube-test).
 *
 * Cobalt applies only rules from the stylesheet file (adblockMain.css), so
 * every look is a static rule gated by a class on <html>; the classes are set
 * by subtitles.js. The player styles each line (span.ytp-caption-segment,
 * tv-player-es6.js) inline, so the rules use !important.
 */

export const SUBTITLE_POSITIONS = ['default', 'raised', 'high'];

/** m = earlier, p = later, in milliseconds (foxi69's keys). */
export const SUBTITLE_DELAYS = [
  'm2000',
  'm1000',
  'm500',
  'm250',
  'off',
  'p250',
  'p500',
  'p1000',
  'p2000'
];

export function subtitleDelayMs(mode) {
  const match = /^([mp])(\d+)$/.exec(String(mode));
  if (!match) return 0;
  return (match[1] === 'm' ? -1 : 1) * Number(match[2]);
}

export function subtitleDelayLabel(mode, earlier, later, off) {
  const ms = subtitleDelayMs(mode);
  if (!ms) return off;
  return `${Math.abs(ms) / 1000} s ${ms < 0 ? earlier : later}`;
}

export const SUBTITLES_AT_START = ['youtube', 'off', 'translated'];

/** Language codes and their names, each in its own language. */
export const TRANSLATE_LANGUAGES = {
  off: '',
  pl: 'Polski',
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  it: 'Italiano',
  pt: 'Português',
  nl: 'Nederlands',
  cs: 'Čeština',
  sk: 'Slovenčina',
  hu: 'Magyar',
  ro: 'Română',
  hr: 'Hrvatski',
  sr: 'Српски',
  sl: 'Slovenščina',
  bg: 'Български',
  el: 'Ελληνικά',
  tr: 'Türkçe',
  uk: 'Українська',
  ru: 'Русский',
  sv: 'Svenska',
  da: 'Dansk',
  fi: 'Suomi',
  no: 'Norsk',
  ar: 'العربية',
  hi: 'हिन्दी',
  id: 'Bahasa Indonesia',
  vi: 'Tiếng Việt',
  th: 'ไทย',
  ja: '日本語',
  ko: '한국어',
  'zh-Hans': '中文 (简体)'
};

export const TEXT_COLORS = {
  default: null,
  white: '#ffffff',
  lightGrey: '#d9d9d9',
  grey: '#b3b3b3',
  darkGrey: '#8c8c8c',
  yellow: '#ffde30',
  orange: '#ffa500',
  red: '#ff5050',
  lightRed: '#ff6b6b'
};

export const OUTLINE_STYLES = ['default', 'soft', 'sharp', 'bold'];
const EDGE_STYLES = ['soft', 'sharp', 'bold'];

/** Outline colour: Black only, as in foxi69 Youtube-test. */
export const OUTLINE_COLORS = {
  black: '#000000'
};

/** Subtitle opacity: 100% (YouTube's, adds nothing) down to 5% in 5% steps. */
export const OPACITIES = { default: null };
for (let pct = 95; pct >= 5; pct -= 5) OPACITIES[`p${pct}`] = pct / 100;

export const BACKGROUNDS = {
  default: null,
  none: 'transparent',
  black50: 'rgba(0, 0, 0, 0.5)',
  black75: 'rgba(0, 0, 0, 0.75)',
  black100: '#000000'
};

/** Layout heights the shadows are sized for: 1080p, and 720p windows. */
export const VIEWPORTS = { 1080: 1, 720: 2 / 3 };

// --- Response hooks (preload) ------------------------------------------------

/**
 * Subtitle Delay: a json3 track's events moved by `delayMs`. One moved before
 * 0 starts at 0 and loses as much of its length. Returns how many moved.
 */
export function shiftCaptions(track, delayMs) {
  if (!track || track.wireMagic !== 'pb3' || !Array.isArray(track.events) || !delayMs) return 0;
  let moved = 0;
  for (const event of track.events) {
    if (!event || typeof event !== 'object' || typeof event.tStartMs !== 'number') continue;
    const start = event.tStartMs + delayMs;
    if (start < 0 && typeof event.dDurationMs === 'number') {
      event.dDurationMs = Math.max(0, event.dDurationMs + start);
    }
    event.tStartMs = Math.max(0, start);
    moved++;
  }
  return moved;
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** `en` matches `en`, `en-GB`...; `zh-Hans` only itself. */
export function sameLanguage(code, target) {
  if (typeof code !== 'string' || typeof target !== 'string') return false;
  const a = code.toLowerCase();
  const b = target.toLowerCase();
  return a === b || (b.indexOf('-') === -1 && a.split('-')[0] === b);
}

function nativeName(code) {
  return TRANSLATE_LANGUAGES[code] || code;
}

/** YouTube sends names as { simpleText } or { runs }: the same shape back. */
function makeName(template, text) {
  if (isObject(template) && Array.isArray(template.runs)) return { runs: [{ text }] };
  return { simpleText: text };
}

/** The base URL with tlang set (no URL constructor needed: Cobalt). */
export function withTlang(baseUrl, code) {
  if (typeof baseUrl !== 'string') return null;
  const value = encodeURIComponent(code);
  if (/[?&]tlang=/.test(baseUrl)) return baseUrl.replace(/([?&]tlang=)[^&#]*/, '$1' + value);
  const hash = baseUrl.indexOf('#');
  const head = hash === -1 ? baseUrl : baseUrl.slice(0, hash);
  const tail = hash === -1 ? '' : baseUrl.slice(hash);
  return head + (head.indexOf('?') === -1 ? '?' : '&') + 'tlang=' + value + tail;
}

function addTranslationLanguage(renderer, code) {
  const list = renderer.translationLanguages;
  // None: nothing on this video is translatable, an entry would be dead.
  if (!Array.isArray(list) || list.length === 0) return;
  let index = -1;
  for (let i = 0; i < list.length; i++) {
    if (isObject(list[i]) && list[i].languageCode === code) {
      index = i;
      break;
    }
  }
  const entry =
    index === -1
      ? {
          languageCode: code,
          languageName: makeName(isObject(list[0]) ? list[0].languageName : null, nativeName(code))
        }
      : list.splice(index, 1)[0];
  list.unshift(entry);
}

function addTranslatedTrack(renderer, code, suffix) {
  const tracks = renderer.captionTracks;
  if (!Array.isArray(tracks) || tracks.length === 0) return;
  for (const t of tracks) {
    if (isObject(t) && sameLanguage(t.languageCode, code)) return;
  }
  // A human-made track first: translating speech recognition doubles the errors.
  let source = null;
  for (const t of tracks) {
    if (!isObject(t) || typeof t.baseUrl !== 'string' || t.isTranslatable === false) continue;
    if (t.kind !== 'asr') {
      source = t;
      break;
    }
    if (!source) source = t;
  }
  if (!source) return;
  const baseUrl = withTlang(source.baseUrl, code);
  if (!baseUrl) return;
  const label = `${nativeName(code)} (${suffix})`;
  const newIndex =
    tracks.push({
      baseUrl,
      name: makeName(source.name, label),
      vssId: `.${code}`,
      languageCode: code,
      isTranslatable: false,
      trackName: label
    }) - 1;
  // The captions menu is built from each audio track's captionTrackIndices.
  if (Array.isArray(renderer.audioTracks)) {
    for (const at of renderer.audioTracks) {
      if (isObject(at) && Array.isArray(at.captionTrackIndices) && at.captionTrackIndices.indexOf(newIndex) === -1) {
        at.captionTrackIndices.push(newIndex);
      }
    }
  }
}

/** A human-made track in `code`, else speech recognition in it. */
export function pickTrack(list, code) {
  if (!Array.isArray(list)) return null;
  let asr = null;
  for (const t of list) {
    if (!isObject(t) || isObject(t.translationLanguage) || !sameLanguage(t.languageCode, code)) continue;
    if (t.kind !== 'asr') return t;
    if (!asr) asr = t;
  }
  return asr;
}

function startWith(renderer, target) {
  if (!Array.isArray(renderer.audioTracks)) return;
  const index = target && Array.isArray(renderer.captionTracks) ? renderer.captionTracks.indexOf(target) : -1;
  for (const at of renderer.audioTracks) {
    if (!isObject(at)) continue;
    if (index >= 0) {
      at.defaultCaptionTrackIndex = index;
      at.captionsInitialState = 'CAPTIONS_INITIAL_STATE_ON_REQUIRED';
    } else {
      delete at.defaultCaptionTrackIndex;
      at.captionsInitialState = 'CAPTIONS_INITIAL_STATE_OFF_RECOMMENDED';
    }
  }
}

/** The video opened on the watch page (not a tile preview), from the URL hash. */
export function openedVideoId(hash) {
  const m = /^#\/watch\b.*[?&]v=([\w-]{11})/.exec(String(hash || ''));
  return m ? m[1] : null;
}

/**
 * The player response edited for the subtitle settings. `opts`:
 *   code: translate language or null; atStart: SUBTITLES_AT_START value;
 *   openedId: the watch page's video id (or null); suffix: "auto-translated".
 * Returns how many caption renderers were changed.
 */
export function patchPlayerResponse(res, opts) {
  if (!isObject(res)) return 0;
  const code = opts && opts.code && TRANSLATE_LANGUAGES[opts.code] ? opts.code : null;
  const atStart = (opts && opts.atStart) || 'youtube';
  if (!code && atStart !== 'off') return 0;
  let changed = 0;
  for (const c of [res, res.playerResponse]) {
    if (!isObject(c) || !isObject(c.captions)) continue;
    const renderer = c.captions.playerCaptionsTracklistRenderer;
    if (!isObject(renderer)) continue;
    changed++;
    if (code) {
      if (Array.isArray(renderer.captionTracks)) {
        for (const t of renderer.captionTracks) {
          // Speech recognition is translatable server side; the TV client
          // sometimes leaves the flag out, which hides Auto-translate.
          if (isObject(t) && t.kind === 'asr' && t.isTranslatable !== true) t.isTranslatable = true;
        }
      }
      addTranslationLanguage(renderer, code);
      addTranslatedTrack(renderer, code, (opts && opts.suffix) || 'auto-translated');
    }
    const videoId = isObject(c.videoDetails) ? c.videoDetails.videoId : null;
    const opened = !!videoId && videoId === (opts && opts.openedId);
    if (atStart === 'off') startWith(renderer, null);
    else if (atStart === 'translated' && code) {
      startWith(renderer, opened ? pickTrack(renderer.captionTracks, code) : null);
    }
  }
  return changed;
}

/** Cheap first look for the JSON.parse hook: a /player response with captions. */
export function hasCaptions(value) {
  return (
    isObject(value) &&
    (isObject(value.captions) || (isObject(value.playerResponse) && isObject(value.playerResponse.captions)))
  );
}

/**
 * The JSON.parse hook's step (adblock-preload.js): a json3 track gets the
 * Subtitle Delay, a /player response the translation and start-up choice.
 * `read` is configRead; `hash` the page's location.hash; `suffix` the
 * translated label's "auto-translated". Never throws.
 */
export function applySubtitleResponse(value, read, hash, suffix) {
  if (!value || typeof value !== 'object') return;
  try {
    if (value.wireMagic === 'pb3') {
      const delay = subtitleDelayMs(read('subtitleDelay'));
      const moved = shiftCaptions(value, delay);
      if (moved) console.info('[ytaf subtitles] delay ' + delay + ' ms on ' + moved + ' lines');
      return;
    }
    if (!hasCaptions(value)) return;
    const code = read('subtitleTranslateLang');
    const atStart = read('subtitlesAtStart');
    const changed = patchPlayerResponse(value, {
      code: code === 'off' ? null : code,
      atStart,
      openedId: openedVideoId(hash),
      suffix
    });
    if (changed) console.info('[ytaf subtitles] player response: translate=' + code + ' atStart=' + atStart);
  } catch (err) {
    // Never let a caption edge case break playback.
    console.warn('[ytaf subtitles] response patch failed', err);
  }
}

// --- Stylesheet ----------------------------------------------------------------

export const SEGMENT = '.ytp-caption-segment';
export const CAPTION_AREA = '.ytp-caption-window-container';
export const BOLD_MIN_CLASS = 'ytaf-subs-bold-min';
const BOLD_MIN_OFFSET = 2;
const BOLD_SIZE_DIVISOR = 16;
export const BOLD_MIN_FONT_SIZE = BOLD_MIN_OFFSET * BOLD_SIZE_DIVISOR;
const WINDOW = `${CAPTION_AREA} .caption-window`;

function rgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function px(v) {
  return `${Math.round(v * 100) / 100}px`;
}

/**
 * Outline (sharp), as Nuvio's contornoNitido: the glyph copied at every whole
 * pixel offset of a disk of radius r, each copy with coverage r + 1 - distance
 * (clamped to 1, dropped at 0.1 and under), no blur.
 */
export function sharpShadow(color, scale = 1) {
  const r = 2 * scale;
  const reach = Math.ceil(r) + 1;
  const parts = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      if (!dx && !dy) continue;
      const weight = Math.min(1, r + 1 - Math.sqrt(dx * dx + dy * dy));
      if (weight <= 0.1) continue;
      parts.push(`${dx}px ${dy}px ${rgba(color, Math.round(weight * 100) / 100)}`);
    }
  }
  return parts.join(', ');
}

/** Outline, as Stremio: 8 shadows ±2.25 px at 1080p, blurred 2.25 px. */
export function softShadow(color, scale = 1) {
  const o = 2.25 * scale;
  const parts = [];
  for (const dy of [-1, 0, 1]) {
    for (const dx of [-1, 0, 1]) {
      if (!dx && !dy) continue;
      parts.push(`${px(dx * o)} ${px(dy * o)} ${px(o)} ${rgba(color, 1)}`);
    }
  }
  return parts.join(', ');
}

/** Outline (bold): eight unblurred shadows at 92% opacity. */
export function boldShadow(color, offset = `${1 / BOLD_SIZE_DIVISOR}em`) {
  const offsets = [`-${offset}`, '0px', offset];
  const ink = rgba(color, 0.92);
  const parts = [];
  for (const y of offsets) {
    for (const x of offsets) {
      if (x === '0px' && y === '0px') continue;
      parts.push(`${x} ${y} ${ink}`);
    }
  }
  return parts.join(', ');
}

const VIEWPORT_SHADOWS = { soft: softShadow, sharp: sharpShadow };

/** The colour an outline is drawn in: Outline's Black is Stremio's #222222. */
export function outlineColor(style, colorKey) {
  const hex = OUTLINE_COLORS[colorKey] || OUTLINE_COLORS.black;
  return style === 'soft' && hex === '#000000' ? '#222222' : hex;
}

export function viewportClass(height) {
  return Number(height) > 0 && Number(height) <= 800 ? 'ytaf-vp-720' : null;
}

export function subtitleCss() {
  const lines = ['/* Subtitles (subtitles-core.mjs) */'];
  lines.push(`html.ytaf-subs-raised ${WINDOW} { transform: translateY(-8vh) !important; }`);
  lines.push(`html.ytaf-subs-high ${WINDOW} { transform: translateY(-16vh) !important; }`);
  for (const [key, hex] of Object.entries(TEXT_COLORS)) {
    if (!hex) continue;
    lines.push(`html.ytaf-subs-color-${key} ${SEGMENT} { color: ${hex} !important; }`);
  }
  for (const style of EDGE_STYLES) {
    for (const colorKey of Object.keys(OUTLINE_COLORS)) {
      const color = outlineColor(style, colorKey);
      const cls = `html.ytaf-subs-edge-${style}-${colorKey}`;
      if (style === 'bold') {
        lines.push(`${cls} ${SEGMENT} { text-shadow: ${boldShadow(color)} !important; }`);
        lines.push(`${cls} ${SEGMENT}.${BOLD_MIN_CLASS} { text-shadow: ${boldShadow(color, `${BOLD_MIN_OFFSET}px`)} !important; }`);
      } else {
        const shadow = VIEWPORT_SHADOWS[style];
        lines.push(`${cls} ${SEGMENT} { text-shadow: ${shadow(color, VIEWPORTS[1080])} !important; }`);
        lines.push(`html.ytaf-vp-720.ytaf-subs-edge-${style}-${colorKey} ${SEGMENT} { text-shadow: ${shadow(color, VIEWPORTS[720])} !important; }`);
      }
    }
  }
  for (const [key, value] of Object.entries(BACKGROUNDS)) {
    if (!value) continue;
    lines.push(`html.ytaf-subs-bg-${key} ${SEGMENT} { background-color: ${value} !important; }`);
  }
  // No box behind the lines either (YouTube's window colour).
  lines.push(`html.ytaf-subs-bg-none ${WINDOW} { background-color: transparent !important; }`);
  for (const [key, value] of Object.entries(OPACITIES)) {
    if (!value) continue;
    lines.push(`html.ytaf-subs-opacity-${key} ${SEGMENT} { opacity: ${value} !important; }`);
  }
  return lines.join('\n');
}

/** The <html> classes for a set of subtitle settings. */
export function subtitleClasses(settings, height) {
  const out = [];
  const s = settings || {};
  if (s.position === 'raised') out.push('ytaf-subs-raised');
  if (s.position === 'high') out.push('ytaf-subs-high');
  if (TEXT_COLORS[s.textColor]) out.push(`ytaf-subs-color-${s.textColor}`);
  if (EDGE_STYLES.indexOf(s.outline) !== -1) {
    const colorKey = OUTLINE_COLORS[s.outlineColor] ? s.outlineColor : 'black';
    out.push(`ytaf-subs-edge-${s.outline}-${colorKey}`);
  }
  if (BACKGROUNDS[s.background]) out.push(`ytaf-subs-bg-${s.background}`);
  if (OPACITIES[s.opacity]) out.push(`ytaf-subs-opacity-${s.opacity}`);
  const vp = viewportClass(height);
  if (vp) out.push(vp);
  return out;
}

/** Every class subtitleClasses can give, to clear the ones no longer wanted. */
export function allSubtitleClasses() {
  const out = ['ytaf-subs-raised', 'ytaf-subs-high', 'ytaf-vp-720'];
  for (const key of Object.keys(TEXT_COLORS)) if (TEXT_COLORS[key]) out.push(`ytaf-subs-color-${key}`);
  for (const style of EDGE_STYLES) {
    for (const colorKey of Object.keys(OUTLINE_COLORS)) out.push(`ytaf-subs-edge-${style}-${colorKey}`);
  }
  for (const key of Object.keys(BACKGROUNDS)) if (BACKGROUNDS[key]) out.push(`ytaf-subs-bg-${key}`);
  for (const key of Object.keys(OPACITIES)) if (OPACITIES[key]) out.push(`ytaf-subs-opacity-${key}`);
  return out;
}
