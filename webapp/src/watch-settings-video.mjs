const SETTINGS_ID = 'playback-settings';
const OVERLAY_STAGE = 'yt-unified-overlay-stage';
const SQUEEZEBACK = 'isSqueezebackCapable';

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

export function installWatchSettingsVideo(doc = document, view = window) {
  let stageElement = null;
  const hookedStages = new WeakSet();

  const bind = () => {
    stageElement = doc.querySelector(OVERLAY_STAGE);
    // TVHTML5 exposes the renderer instance on its host element.
    const stage = stageElement && stageElement.__instance;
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
