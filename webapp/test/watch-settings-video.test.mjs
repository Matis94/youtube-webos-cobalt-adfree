import assert from 'node:assert/strict';
import test from 'node:test';
import { installWatchSettingsVideo, keepWatchSettingsVideo } from '../src/watch-settings-video.mjs';

const settings = { uniqueId: 'playback-settings' };
const quality = { uniqueId: 'CLIENT_OVERLAY_TYPE_VIDEO_QUALITY' };
const comments = { uniqueId: 'video-comments' };

function fixture(page = 'WEB_PAGE_TYPE_WATCH') {
  const doc = { body: { classList: new Set([page]) } };
  doc.body.classList.contains = doc.body.classList.has;
  const switches = { isSqueezebackCapable: true };
  const view = { tectonicConfig: { featureSwitches: switches } };
  const seen = [];
  let settingsVisible = false;
  const stage = {
    AF: id => settingsVisible && id === settings.uniqueId,
    open(overlay) {
      assert.equal(this, stage);
      seen.push(switches.isSqueezebackCapable);
      if (overlay === settings) settingsVisible = true;
      return overlay;
    }
  };
  return { doc, view, switches, seen, stage };
}

test('only an open playback settings panel and its submenus keep full-size video', () => {
  const { doc, view, switches, seen, stage } = fixture();
  assert.equal(keepWatchSettingsVideo(stage, doc, view), true);
  assert.equal(stage.open(comments), comments);
  assert.equal(stage.open(settings), settings);
  assert.equal(stage.open(quality), quality);
  assert.deepEqual(seen, [true, false, false]);
  assert.equal(switches.isSqueezebackCapable, true);
});

test('browse and Shorts keep their existing layout', () => {
  for (const page of ['WEB_PAGE_TYPE_BROWSE', 'WEB_PAGE_TYPE_SHORTS']) {
    const { doc, view, seen, stage } = fixture(page);
    keepWatchSettingsVideo(stage, doc, view);
    stage.open(settings);
    assert.deepEqual(seen, [true]);
  }
});

test('the switch is restored when the native overlay throws', () => {
  const { doc, view, switches, stage } = fixture();
  stage.open = () => {
    assert.equal(switches.isSqueezebackCapable, false);
    throw new Error('native overlay failed');
  };
  keepWatchSettingsVideo(stage, doc, view);
  assert.throws(() => stage.open(settings), /native overlay failed/);
  assert.equal(switches.isSqueezebackCapable, true);
});

test('an immutable feature configuration falls back to the native menu', () => {
  const { doc, view, switches, seen, stage } = fixture();
  Object.freeze(switches);
  keepWatchSettingsVideo(stage, doc, view);
  assert.equal(stage.open(settings), settings);
  assert.deepEqual(seen, [true]);
});

test('the overlay stage is hooked on mount and rebound if YouTube replaces it', () => {
  const { doc, view, stage, seen } = fixture();
  const next = fixture();
  let activeElement = null;
  let onMutation;
  let connected = false;
  const events = {};
  doc.querySelector = selector => {
    assert.equal(selector, 'yt-unified-overlay-stage');
    return activeElement;
  };
  doc.documentElement = { contains: element => element === activeElement };
  doc.addEventListener = (name, callback) => { events[name] = callback; };
  view.addEventListener = (name, callback) => { events[name] = callback; };
  view.MutationObserver = class {
    constructor(callback) { onMutation = callback; }
    observe() { connected = true; }
    disconnect() { connected = false; }
  };

  installWatchSettingsVideo(doc, view);
  assert.equal(connected, true);
  activeElement = { __instance: stage };
  onMutation();
  assert.equal(connected, false);
  stage.open(settings);
  assert.deepEqual(seen, [false]);

  next.stage.open = () => { assert.equal(view.tectonicConfig.featureSwitches.isSqueezebackCapable, false); };
  activeElement = { __instance: next.stage };
  events.hashchange();
  assert.equal(connected, false);
  next.stage.open(settings);
});
