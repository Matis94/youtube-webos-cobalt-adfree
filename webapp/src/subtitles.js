/**
 * Subtitles at run time: the <html> classes for position, colour, outline and
 * background, opacity (rules in appearance.generated.css, from subtitles-core.mjs), and
 * YouTube's own caption style kept (foxi69 caption-style.js, from TizenTube).
 * Delay and translation are done in the preload's JSON.parse hook.
 */
import { configRead, configWrite } from './config.js';
import {
  subtitleClasses, allSubtitleClasses, SEGMENT, CAPTION_AREA, BOLD_MIN_CLASS, BOLD_MIN_FONT_SIZE
} from './subtitles-core.mjs';

const SETTING_KEYS = [
  'subtitlePosition',
  'subtitleTextColor',
  'subtitleOutline',
  'subtitleOutlineColor',
  'subtitleBackground',
  'subtitleOpacity'
];

export function subtitleSettings() {
  return {
    position: configRead('subtitlePosition'),
    textColor: configRead('subtitleTextColor'),
    outline: configRead('subtitleOutline'),
    outlineColor: configRead('subtitleOutlineColor'),
    background: configRead('subtitleBackground'),
    opacity: configRead('subtitleOpacity')
  };
}

// The stylesheet scales the shadows with em. Cobalt has no max() for
// text-shadow, so mark captions below 32 px for the 2 px minimum rule.
let boldObserver;

function collectBoldSegments(node, segments) {
  if (node.nodeType !== 1) return;
  if (node.matches(SEGMENT)) segments.add(node);
  const children = node.querySelectorAll(SEGMENT);
  for (let i = 0; i < children.length; i++) segments.add(children[i]);
}

function updateBoldMinimum(segments) {
  const measurements = [];
  for (const segment of segments) {
    if (!document.documentElement.contains(segment)) continue;
    const min = parseFloat(window.getComputedStyle(segment).fontSize) < BOLD_MIN_FONT_SIZE;
    if (segment.classList.contains(BOLD_MIN_CLASS) !== min) measurements.push([segment, min]);
  }
  for (const [segment, min] of measurements) {
    if (min) segment.classList.add(BOLD_MIN_CLASS);
    else segment.classList.remove(BOLD_MIN_CLASS);
  }
}

function refreshBoldMinimum() {
  updateBoldMinimum(Array.from(document.querySelectorAll(SEGMENT)));
}

function isCaptionElement(node) {
  if (node.matches(SEGMENT)) return true;
  for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.matches(CAPTION_AREA)) return true;
  }
  return false;
}

function watchBoldMinimum(active, root) {
  if (typeof MutationObserver !== 'function' || typeof window.getComputedStyle !== 'function') return;
  if (!active && boldObserver) {
    boldObserver.disconnect();
    boldObserver = undefined;
    window.removeEventListener('resize', refreshBoldMinimum);
    const marked = document.querySelectorAll(`${SEGMENT}.${BOLD_MIN_CLASS}`);
    for (let i = 0; i < marked.length; i++) marked[i].classList.remove(BOLD_MIN_CLASS);
  }
  if (!active || boldObserver) return;

  boldObserver = new MutationObserver((records) => {
    const segments = new Set();
    for (const record of records) {
      if (record.type === 'attributes') {
        if (isCaptionElement(record.target)) collectBoldSegments(record.target, segments);
      } else {
        const nodes = record.addedNodes;
        for (let i = 0; i < nodes.length; i++) collectBoldSegments(nodes[i], segments);
      }
    }
    updateBoldMinimum(segments);
  });
  boldObserver.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  window.addEventListener('resize', refreshBoldMinimum);
  refreshBoldMinimum();
}

export function applySubtitleClasses() {
  const root = document.documentElement;
  if (!root || !root.classList) return [];
  const settings = subtitleSettings();
  const wanted = subtitleClasses(settings, window.innerHeight);
  for (const cls of allSubtitleClasses()) {
    if (wanted.indexOf(cls) === -1) root.classList.remove(cls);
  }
  for (const cls of wanted) root.classList.add(cls);
  watchBoldMinimum(settings.outline === 'bold', root);
  return wanted;
}

// --- YouTube's caption style kept ----------------------------------------------
//
// YouTube TV keeps the style picked in its settings (font, size, colours) in
// localStorage as yt-player-caption-display-settings, { data, expiration,
// creation }, and drops it at its expiration (about a month). Its expiration
// is moved a year on, and the data copied into our settings, so a record that
// is gone (storage emptied) is written back.

const CAPTION_KEY = 'yt-player-caption-display-settings';
const BACKUP_KEY = 'captionStyleBackup';
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_CHECK_GAP_MS = 5000;
let lastCheck = 0;

export function keepCaptionStyle(now = Date.now()) {
  lastCheck = now;
  let storage;
  try {
    storage = window.localStorage;
  } catch (err) {
    return 'no-storage';
  }
  if (!storage) return 'no-storage';
  try {
    const raw = storage.getItem(CAPTION_KEY);
    if (raw) {
      let record = null;
      try {
        record = JSON.parse(raw);
      } catch (err) {
        record = null;
      }
      if (!record || typeof record !== 'object' || typeof record.data !== 'string') return 'foreign';
      if (configRead(BACKUP_KEY) !== record.data) configWrite(BACKUP_KEY, record.data);
      if (!(Number(record.expiration) - now > RENEW_BEFORE_MS)) {
        storage.setItem(
          CAPTION_KEY,
          JSON.stringify({
            data: record.data,
            expiration: now + ONE_YEAR_MS,
            creation: Number(record.creation) || now
          })
        );
        return 'renewed';
      }
      return 'kept';
    }
    const backup = configRead(BACKUP_KEY);
    if (typeof backup === 'string' && backup) {
      storage.setItem(
        CAPTION_KEY,
        JSON.stringify({ data: backup, expiration: now + ONE_YEAR_MS, creation: now })
      );
      console.info('[ytaf subtitles] caption style restored');
      return 'restored';
    }
    return 'none';
  } catch (err) {
    return 'refused';
  }
}

let started = false;

export function initSubtitles() {
  if (started) return;
  started = true;
  const classes = applySubtitleClasses();
  const style = keepCaptionStyle();
  console.info(
    '[ytaf subtitles] start: classes=' + (classes.join(' ') || '-') +
      ' style=' + style +
      ' delay=' + configRead('subtitleDelay') +
      ' translate=' + configRead('subtitleTranslateLang') +
      ' atStart=' + configRead('subtitlesAtStart') +
      ' viewport=' + window.innerWidth + 'x' + window.innerHeight
  );
  document.addEventListener('ytaf-config-changed', (evt) => {
    const key = evt && evt.detail && evt.detail.key;
    if (SETTING_KEYS.indexOf(key) !== -1) {
      console.info('[ytaf subtitles] classes=' + (applySubtitleClasses().join(' ') || '-'));
    }
  });
  window.addEventListener('hashchange', () => {
    if (Date.now() - lastCheck >= MIN_CHECK_GAP_MS) keepCaptionStyle();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) keepCaptionStyle();
  });
}
