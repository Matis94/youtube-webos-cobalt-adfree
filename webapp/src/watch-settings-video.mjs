const SETTINGS_ID = 'playback-settings';
const OVERLAY_STAGE = 'yt-unified-overlay-stage';
const SQUEEZEBACK = 'isSqueezebackCapable';
const SETTINGS_OPEN_CLASS = 'ytaf-playback-settings-open';
const PLAYBACK_PANEL_IDS = new Set([
  SETTINGS_ID,
  'quality-selector',
  'playback-speed',
  'audio-overlay',
  'audio-options',
  'CLIENT_OVERLAY_TYPE_CAPTIONS_LANGUAGE',
  'CLIENT_OVERLAY_TYPE_CAPTIONS_STYLE',
  'CLIENT_OVERLAY_TYPE_CAPTIONS_SETTING',
  'CLIENT_OVERLAY_TYPE_CAPTIONS_AUTO_TRANSLATE',
  'CLIENT_OVERLAY_TYPE_LIVE_LATENCY_SETTINGS'
]);

export function keepWatchSettingsVideo(stage, doc, view) {
  if (!stage || typeof stage.open !== 'function') return false;
  const open = stage.open;

  const openWithStableVideo = function (overlay, ...args) {
    const watchPage = doc.body &&
      doc.body.classList.contains('WEB_PAGE_TYPE_WATCH');
    if (!watchPage || !overlay) return open.call(this, overlay, ...args);

    const isSettings = overlay.uniqueId === SETTINGS_ID ||
      (typeof this.AF === 'function' && this.AF(SETTINGS_ID));
    const switches = view.tectonicConfig && view.tectonicConfig.featureSwitches;
    if (!isSettings || !switches || switches[SQUEEZEBACK] !== true) {
      return open.call(this, overlay, ...args);
    }

    // The overlay stage emits "opened" synchronously. Its watch-page listener
    // checks this switch before applying the smaller player geometry.
    try {
      switches[SQUEEZEBACK] = false;
    } catch {
      return open.call(this, overlay, ...args);
    }
    try {
      return open.call(this, overlay, ...args);
    } finally {
      switches[SQUEEZEBACK] = true;
    }
  };

  try {
    stage.open = openWithStableVideo;
  } catch {
    return false;
  }
  return true;
}

function watchSettingsAppearance(stage, root) {
  // The overlay stage's service reports when its visible panel stack changes.
  const overlays = stage.Pa;
  if (!overlays || typeof overlays.on !== 'function') return null;
  const setOpen = (open) => {
    if (open) root.classList.add(SETTINGS_OPEN_CLASS);
    else root.classList.remove(SETTINGS_OPEN_CLASS);
  };
  const currentOverlay = typeof stage.ya === 'function' ? stage.ya() : null;
  setOpen(currentOverlay && PLAYBACK_PANEL_IDS.has(currentOverlay.uniqueId));
  const unsubscribe = overlays.on('stack_updated', (stack) => {
    let visibleOverlay = null;
    if (Array.isArray(stack)) {
      for (let i = stack.length - 1; i >= 0; i--) {
        const entry = stack[i];
        if (entry && entry.isVisible) {
          visibleOverlay = entry.overlay;
          break;
        }
      }
    }
    setOpen(visibleOverlay && PLAYBACK_PANEL_IDS.has(visibleOverlay.uniqueId));
  });
  return () => {
    if (typeof unsubscribe === 'function') unsubscribe();
    setOpen(false);
  };
}

export function installWatchSettingsVideo(doc = document, view = window) {
  let stageElement = null;
  let appearanceStage = null;
  let stopWatchingAppearance = null;
  const hookedStages = new WeakSet();

  const bind = () => {
    stageElement = doc.querySelector(OVERLAY_STAGE);
    // TVHTML5 exposes the renderer instance on its host element.
    const stage = stageElement && stageElement.__instance;
    if (stage !== appearanceStage) {
      if (stopWatchingAppearance) stopWatchingAppearance();
      appearanceStage = stage;
      stopWatchingAppearance = stage && watchSettingsAppearance(stage, doc.documentElement);
    }
    if (!stage || typeof stage.open !== 'function') return;
    if (!hookedStages.has(stage)) {
      hookedStages.add(stage);
      keepWatchSettingsVideo(stage, doc, view);
    }
    observer.disconnect();
  };

  const observer = new view.MutationObserver(bind);
  const ensureBound = () => {
    if (stageElement && doc.documentElement.contains(stageElement) &&
        hookedStages.has(stageElement.__instance)) return;
    observer.observe(doc.documentElement, { childList: true, subtree: true });
    bind();
  };

  view.addEventListener('hashchange', ensureBound);
  doc.addEventListener('keydown', ensureBound, true);
  doc.addEventListener('click', ensureBound, true);
  ensureBound();
}
