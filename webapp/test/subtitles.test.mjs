import assert from 'node:assert/strict';
import test from 'node:test';
import {
  allSubtitleClasses,
  hasCaptions,
  openedVideoId,
  outlineColor,
  patchPlayerResponse,
  pickTrack,
  sharpShadow,
  shiftCaptions,
  softShadow,
  boldShadow,
  subtitleClasses,
  subtitleCss,
  subtitleDelayMs,
  SUBTITLE_DELAYS,
  withTlang
} from '../src/subtitles-core.mjs';

test('delay modes map to milliseconds', () => {
  assert.equal(subtitleDelayMs('off'), 0);
  assert.equal(subtitleDelayMs('m500'), -500);
  assert.equal(subtitleDelayMs('p2000'), 2000);
  assert.ok(SUBTITLE_DELAYS.includes('off'));
});

test('a json3 track is shifted, starts clamped at 0', () => {
  const track = {
    wireMagic: 'pb3',
    events: [
      { tStartMs: 300, dDurationMs: 1000 },
      { tStartMs: 5000, dDurationMs: 2000 },
      { id: 1 }
    ]
  };
  assert.equal(shiftCaptions(track, -500), 2);
  assert.deepEqual(track.events[0], { tStartMs: 0, dDurationMs: 800 });
  assert.deepEqual(track.events[1], { tStartMs: 4500, dDurationMs: 2000 });
  assert.equal(shiftCaptions({ events: [{ tStartMs: 1 }] }, 500), 0, 'not a pb3 track');
  assert.equal(shiftCaptions(track, 0), 0);
});

test('tlang is set without the URL constructor', () => {
  assert.equal(withTlang('https://x/api/timedtext?v=a&lang=en', 'pl'), 'https://x/api/timedtext?v=a&lang=en&tlang=pl');
  assert.equal(withTlang('https://x/t?tlang=de&v=a', 'pl'), 'https://x/t?tlang=pl&v=a');
  assert.equal(withTlang('https://x/t', 'zh-Hans'), 'https://x/t?tlang=zh-Hans');
});

function playerResponse() {
  return {
    videoDetails: { videoId: 'abcdefghijk' },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          { baseUrl: 'https://x/t?v=1&lang=en&kind=asr', kind: 'asr', languageCode: 'en', name: { runs: [{ text: 'English (auto)' }] } },
          { baseUrl: 'https://x/t?v=1&lang=de', languageCode: 'de', isTranslatable: true, name: { runs: [{ text: 'Deutsch' }] } }
        ],
        audioTracks: [{ captionTrackIndices: [0, 1], defaultCaptionTrackIndex: 0 }],
        translationLanguages: [
          { languageCode: 'fr', languageName: { runs: [{ text: 'French' }] } },
          { languageCode: 'pl', languageName: { runs: [{ text: 'Polish' }] } }
        ]
      }
    }
  };
}

test('translation: language pinned first, translated track added from a human track', () => {
  const res = playerResponse();
  assert.ok(hasCaptions(res));
  assert.equal(patchPlayerResponse(res, { code: 'pl', atStart: 'youtube' }), 1);
  const r = res.captions.playerCaptionsTracklistRenderer;
  assert.equal(r.translationLanguages[0].languageCode, 'pl');
  assert.equal(r.translationLanguages.length, 2);
  assert.equal(r.captionTracks[0].isTranslatable, true, 'ASR flagged translatable');
  const added = r.captionTracks[2];
  assert.equal(added.languageCode, 'pl');
  assert.equal(added.baseUrl, 'https://x/t?v=1&lang=de&tlang=pl');
  assert.deepEqual(added.name, { runs: [{ text: 'Polski (auto-translated)' }] });
  assert.deepEqual(r.audioTracks[0].captionTrackIndices, [0, 1, 2]);
  assert.equal(r.audioTracks[0].defaultCaptionTrackIndex, 0, "YouTube's choice untouched");
});

test('translation: no track added when the language is there', () => {
  const res = playerResponse();
  patchPlayerResponse(res, { code: 'de' });
  const r = res.captions.playerCaptionsTracklistRenderer;
  assert.equal(r.captionTracks.length, 2);
  assert.equal(r.translationLanguages[0].languageCode, 'de');
  assert.deepEqual(r.translationLanguages[0].languageName, { runs: [{ text: 'Deutsch' }] });
});

test('at start: Translated only for the opened video, Off drops the default', () => {
  const opened = playerResponse();
  patchPlayerResponse(opened, { code: 'pl', atStart: 'translated', openedId: 'abcdefghijk' });
  let at = opened.captions.playerCaptionsTracklistRenderer.audioTracks[0];
  assert.equal(at.defaultCaptionTrackIndex, 2);
  assert.equal(at.captionsInitialState, 'CAPTIONS_INITIAL_STATE_ON_REQUIRED');

  const preview = playerResponse();
  patchPlayerResponse(preview, { code: 'pl', atStart: 'translated', openedId: 'zzzzzzzzzzz' });
  at = preview.captions.playerCaptionsTracklistRenderer.audioTracks[0];
  assert.equal(at.defaultCaptionTrackIndex, undefined);
  assert.equal(at.captionsInitialState, 'CAPTIONS_INITIAL_STATE_OFF_RECOMMENDED');

  const off = playerResponse();
  assert.equal(patchPlayerResponse(off, { code: null, atStart: 'off' }), 1);
  at = off.captions.playerCaptionsTracklistRenderer.audioTracks[0];
  assert.equal(at.defaultCaptionTrackIndex, undefined);
  assert.equal(off.captions.playerCaptionsTracklistRenderer.captionTracks.length, 2, 'nothing translated');

  assert.equal(patchPlayerResponse(playerResponse(), { code: null, atStart: 'youtube' }), 0);
  assert.equal(patchPlayerResponse(playerResponse(), { code: 'xx' }), 0, 'unknown language ignored');
});

test('pickTrack prefers a human track, then speech recognition', () => {
  const list = [
    { languageCode: 'en', kind: 'asr' },
    { languageCode: 'en-GB' },
    { languageCode: 'en', translationLanguage: { languageCode: 'pl' } }
  ];
  assert.equal(pickTrack(list, 'en'), list[1]);
  assert.equal(pickTrack([list[0]], 'en'), list[0]);
  assert.equal(pickTrack(list, 'pl'), null);
});

test('opened video comes from the TV hash', () => {
  assert.equal(openedVideoId('#/watch?v=abcdefghijk&t=3'), 'abcdefghijk');
  assert.equal(openedVideoId('#/browse?c=FEtopics'), null);
});

test('Outline (sharp) is Nuvio TV: a 2 px disk, no blur, coverage r+1-d', () => {
  const parts = sharpShadow('#000000').split(/, (?=-?[0-9.]+px )/);
  // Whole-pixel offsets within distance 2.9 (coverage over 0.1).
  assert.equal(parts.length, 24);
  assert.ok(parts.includes('2px 0px rgb(0, 0, 0)'));
  assert.ok(parts.includes('2px 1px rgba(0, 0, 0, 0.76)'));
  assert.ok(parts.includes('2px 2px rgba(0, 0, 0, 0.17)'));
  assert.ok(parts.every((p) => p.split(' ').length <= 6), 'no blur value');
});

test('Outline is Stremio: 8 shadows 2.25 px, blurred 2.25 px, Black #222222', () => {
  const parts = softShadow(outlineColor('soft', 'black')).split(/, (?=-?[0-9.]+px )/);
  assert.equal(parts.length, 8);
  assert.ok(parts.includes('2.25px 2.25px 2.25px rgb(34, 34, 34)'));
  assert.equal(outlineColor('sharp', 'black'), '#000000');
  assert.equal(outlineColor('soft', 'white'), '#222222'); // only Black: anything else falls back
});

test('classes follow the settings; every class has a rule', () => {
  const classes = subtitleClasses(
    { position: 'high', textColor: 'lightGrey', outline: 'sharp', outlineColor: 'black', background: 'none' },
    720
  );
  assert.deepEqual(classes, [
    'ytaf-subs-high',
    'ytaf-subs-color-lightGrey',
    'ytaf-subs-edge-sharp-black',
    'ytaf-subs-bg-none',
    'ytaf-vp-720'
  ]);
  assert.deepEqual(subtitleClasses({ position: 'default', textColor: 'default', outline: 'default', background: 'default' }, 1080), []);
  const css = subtitleCss();
  for (const cls of allSubtitleClasses()) assert.ok(css.includes(`.${cls}`), cls);
  assert.ok(!css.includes('var('));
  assert.match(css, /html\.ytaf-subs-color-lightGrey \.ytp-caption-segment \{ color: #d9d9d9 !important; \}/);
});

test('opacity: 100% adds nothing, 5..95% set opacity; outline colour is Black only', () => {
  assert.deepEqual(subtitleClasses({ opacity: 'default' }, 1080), []);
  assert.deepEqual(subtitleClasses({ opacity: 'p50' }, 1080), ['ytaf-subs-opacity-p50']);
  assert.deepEqual(subtitleClasses({ outline: 'sharp', outlineColor: 'red' }, 1080), ['ytaf-subs-edge-sharp-black']);
  const css = subtitleCss();
  assert.match(css, /html\.ytaf-subs-opacity-p5 \.ytp-caption-segment \{ opacity: 0\.05 !important; \}/);
  assert.ok(!css.includes('ytaf-subs-opacity-default'));
  assert.ok(!css.includes('ytaf-subs-edge-soft-red'));
});

test('Outline (bold): eight unblurred 92% black shadows, relative to the font with a 2 px floor', () => {
  for (const [parts, offset] of [[boldShadow('#000000'), '0.0625em'], [boldShadow('#000000', '2px'), '2px']]) {
    const offsets = [`-${offset}`, '0px', offset];
    const expected = offsets.flatMap(x => offsets.filter(y => x !== '0px' || y !== '0px')
      .map(y => `${x} ${y} rgba(0, 0, 0, 0.92)`));
    assert.deepEqual(parts.split(/, (?=-?[0-9.]+(?:px|em) )/).sort(), expected.sort());
  }
  assert.deepEqual(subtitleClasses({ outline: 'bold' }, 1080), ['ytaf-subs-edge-bold-black']);
  const css = subtitleCss();
  assert.ok(css.includes(`html.ytaf-subs-edge-bold-black .ytp-caption-segment { text-shadow: ${boldShadow('#000000')} !important; }`));
  assert.ok(css.includes(`html.ytaf-subs-edge-bold-black .ytp-caption-segment.ytaf-subs-bold-min { text-shadow: ${boldShadow('#000000', '2px')} !important; }`));
  assert.doesNotMatch(css, /html\.ytaf-vp-720\.ytaf-subs-edge-bold-black/);
});

test('Bold marks small captions on activation, redraw, and font changes, then cleans up when disabled', async () => {
  const marker = 'ytaf-subs-bold-min';
  const caption = '.ytp-caption-segment';
  const area = '.ytp-caption-window-container';
  const size = new Map();
  const captions = [];
  const resizeListeners = new Set();
  const makeElement = (selector, parentElement) => {
    const names = new Set();
    return {
      nodeType: 1,
      parentElement,
      classList: { add: name => names.add(name), remove: name => names.delete(name), contains: name => names.has(name) },
      matches: test => selector === test,
      querySelectorAll: test => test === caption && selector === area ? captions : []
    };
  };
  const root = { ...makeElement('html', null), contains: node => captions.includes(node) };
  const container = makeElement(area, root);
  const addCaption = (fontSize) => {
    const line = makeElement(caption, container);
    captions.push(line);
    size.set(line, fontSize);
    return line;
  };
  const small = addCaption('24px');
  const normal = addCaption('44px');
  const config = { subtitleOutline: 'bold' };
  let observer;
  globalThis.window = {
    innerHeight: 720,
    __ytafConfigState: config,
    getComputedStyle: line => ({ fontSize: size.get(line) }),
    addEventListener: (type, listener) => { if (type === 'resize') resizeListeners.add(listener); },
    removeEventListener: (type, listener) => { if (type === 'resize') resizeListeners.delete(listener); }
  };
  globalThis.document = {
    documentElement: root,
    querySelectorAll: selector => selector === caption ? captions : captions.filter(line => line.classList.contains(marker))
  };
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(target, options) {
      assert.equal(target, root);
      assert.deepEqual(options.attributeFilter, ['style']);
      observer = this;
    }
    disconnect() { observer = undefined; }
  };
  try {
    const { applySubtitleClasses } = await import('../src/subtitles.js');
    applySubtitleClasses();
    assert.ok(root.classList.contains('ytaf-subs-edge-bold-black'));
    assert.ok(small.classList.contains(marker));
    assert.ok(!normal.classList.contains(marker));

    const newSmall = addCaption('31px');
    observer.callback([{ type: 'childList', addedNodes: [newSmall] }]);
    assert.ok(newSmall.classList.contains(marker));

    size.set(small, '32px');
    size.set(normal, '28px');
    observer.callback([{ type: 'attributes', target: container }]);
    assert.ok(!small.classList.contains(marker));
    assert.ok(normal.classList.contains(marker));

    size.set(newSmall, '72px');
    for (const resize of resizeListeners) resize();
    assert.ok(!newSmall.classList.contains(marker));

    config.subtitleOutline = 'soft';
    applySubtitleClasses();
    assert.equal(observer, undefined);
    assert.equal(resizeListeners.size, 0);
    assert.ok(!normal.classList.contains(marker));
    assert.ok(root.classList.contains('ytaf-subs-edge-soft-black'));
  } finally {
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.MutationObserver;
  }
});
