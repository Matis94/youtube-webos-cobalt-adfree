/*global navigate*/

// import './spatial-navigation-polyfill.js';
import './navigation-checkbox.js';

import './ui.css';

import { configRead, configWrite } from './config.js';
import { checkboxTools } from './checkboxTools.js';
import { choiceTools } from './choiceTools.js';
import { text as languageText } from './languages/index.js';
import { sponsorBlockCategoryColors } from './sponsorblock-categories.js';
import {
  isSubtitleShortcut,
  toggleSubtitles
} from './subtitle-shortcut.js';
import {
  LOGO_STYLES,
  appearanceDiagnostics,
  SHELF_OPACITY_STEPS,
  UI_BRIGHTNESS_STEPS,
  menuColors,
  syncNotificationOled
} from './appearance.js';
import { onNetLogUrl } from './net-log.js';
import {
  BACKGROUNDS,
  OUTLINE_COLORS,
  OUTLINE_STYLES,
  SUBTITLE_DELAYS,
  SUBTITLE_POSITIONS,
  SUBTITLES_AT_START,
  TEXT_COLORS,
  TRANSLATE_LANGUAGES,
  subtitleDelayLabel
} from './subtitles-core.mjs';

let lastTabIndex = 0;

function text(key) {
  return languageText('ui', key);
}

export function userScriptStartUI() {
  if (window.__ytafUiInitialized && document.querySelector('.ytaf-ui-container')) {
    return;
  }
  window.__ytafUiInitialized = true;
  console.info('[ytaf] userScriptStartUI() called');

  const ARROW_KEY_CODE = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };
  const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  let lastGreenKeyAt = 0;
  let currentFocusIndex = -1;
  let menuScrollFrame = null;
  let menuOffset = 0;
  let menuContent = null;
  let menuViewport = null;
  let heldDirection = null;
  let heldDirectionAt = 0;
  let heldMoveAt = 0;
  let directionMoveFrame = null;
  let heldActivationControl = null;

  function getDirectionFromEvent(evt) {
    const key = (evt.key || '').toLowerCase();
    const code = (evt.code || '').toLowerCase();
    const keyCode = evt.keyCode ?? evt.which ?? evt.charCode;

    if (code === 'arrowup' || key === 'arrowup' || key === 'up' || keyCode === 38) {
      return 'up';
    }
    if (code === 'arrowdown' || key === 'arrowdown' || key === 'down' || keyCode === 40) {
      return 'down';
    }
    if (code === 'arrowleft' || key === 'arrowleft' || key === 'left' || keyCode === 37) {
      return 'left';
    }
    if (code === 'arrowright' || key === 'arrowright' || key === 'right' || keyCode === 39) {
      return 'right';
    }

    return null;
  }

  function getRemoteKeyCode(evt) {
    return evt.keyCode || evt.which || evt.charCode || 0;
  }

  function isGreenKey(evt) {
    const keyCode = getRemoteKeyCode(evt);
    return keyCode === 404 || keyCode === 172;
  }

  function getPlaybackRateShortcut(evt) {
    const keyCode = getRemoteKeyCode(evt);
    const key = evt.key || '';

    if (key === '1' || evt.code === 'Digit1' || keyCode === 49) return -1;
    if (key === '3' || evt.code === 'Digit3' || keyCode === 51) return 1;
    return 0;
  }

  function adjustPlaybackRate(direction) {
    const video = document.querySelector('video');
    if (!video) return false;

    const currentRate = Number(video.playbackRate) || 1;
    const currentIndex = PLAYBACK_RATES.findIndex(
      (rate) => Math.abs(rate - currentRate) < 0.01
    );
    const nearestIndex = PLAYBACK_RATES.reduce(
      (nearest, rate, index) =>
        Math.abs(rate - currentRate) < Math.abs(PLAYBACK_RATES[nearest] - currentRate)
          ? index
          : nearest,
      0
    );
    const nextIndex = Math.max(
      0,
      Math.min(
        PLAYBACK_RATES.length - 1,
        (currentIndex === -1 ? nearestIndex : currentIndex) + direction
      )
    );
    const nextRate = PLAYBACK_RATES[nextIndex];

    if (nextRate === currentRate) return true;

    video.playbackRate = nextRate;
    showNotification(`Playback speed: ${nextRate}x`, 1800, 'green');
    return true;
  }

  function scrollMenuItemIntoView(item) {
    if (!item || !menuContent || !menuViewport || !uiContainer.contains(item)) return;

    // Cobalt resets an overflow container's scrollTop after programmatic focus.
    // Keep the viewport fixed and move its inner panel instead.
    uiContainer.scrollTop = 0;

    const visibleMargin = 8;
    const row = item.parentElement && uiContainer.contains(item.parentElement)
      ? item.parentElement
      : item;
    const viewportRect = menuViewport.getBoundingClientRect();
    const itemRect = row.getBoundingClientRect();
    const visibleTop = viewportRect.top + visibleMargin;
    const visibleBottom = viewportRect.bottom - visibleMargin;

    if (itemRect.top < visibleTop) {
      menuOffset += itemRect.top - visibleTop;
    } else if (itemRect.bottom > visibleBottom) {
      menuOffset += itemRect.bottom - visibleBottom;
    }

    const viewportHeight = Math.max(0, visibleBottom - visibleTop);
    const maximumOffset = Math.max(0, menuContent.scrollHeight - viewportHeight);
    menuOffset = Math.max(0, Math.min(maximumOffset, menuOffset));
    menuContent.style.top = `${-menuOffset}px`;
  }

  function queueMenuItemScroll(item) {
    if (menuScrollFrame !== null) {
      window.cancelAnimationFrame(menuScrollFrame);
    }
    menuScrollFrame = window.requestAnimationFrame(() => {
      menuScrollFrame = null;
      scrollMenuItemIntoView(item);
    });
  }

  // The open tab's controls (the other pages are hidden).
  function getFocusableItems() {
    const scope = (pages && pages[TABS[activeTab]]) || uiContainer;
    return Array.from(scope.querySelectorAll('[tabindex]')).filter(
      (item) => item.tabIndex > 0
    );
  }

  function moveFocus(dir) {
    const focusableItems = getFocusableItems();

    if (focusableItems.length === 0) {
      return;
    }

    if (currentFocusIndex < 0 || currentFocusIndex >= focusableItems.length) {
      const activeIndex = focusableItems.findIndex(
        (item) => item === document.activeElement
      );
      currentFocusIndex = activeIndex === -1 ? 0 : activeIndex;
    }

    if (dir === 'down' || dir === 'right') {
      currentFocusIndex = (currentFocusIndex + 1) % focusableItems.length;
    } else if (dir === 'up' || dir === 'left') {
      currentFocusIndex =
        (currentFocusIndex - 1 + focusableItems.length) % focusableItems.length;
    }

    const nextItem = focusableItems[currentFocusIndex];
    if (nextItem) {
      nextItem.focus();
      queueMenuItemScroll(nextItem);
      lastTabIndex = nextItem.tabIndex;
    }
  }

  function queueDirectionMove(direction) {
    if (directionMoveFrame !== null) return;

    const focusBeforeEvent = document.activeElement;
    directionMoveFrame = window.requestAnimationFrame(() => {
      directionMoveFrame = null;
      const focusAfterEvent = document.activeElement;

      // Some Cobalt versions perform native spatial navigation before the
      // cancelled key event settles. Accept that move instead of adding one.
      if (
        focusAfterEvent &&
        focusAfterEvent !== focusBeforeEvent &&
        uiContainer.contains(focusAfterEvent) &&
        focusAfterEvent.tabIndex > 0
      ) {
        const focusableItems = getFocusableItems();
        currentFocusIndex = focusableItems.indexOf(focusAfterEvent);
        lastTabIndex = focusAfterEvent.tabIndex;
        queueMenuItemScroll(focusAfterEvent);
        return;
      }

      moveFocus(direction);
    });
  }

  const uiContainer = document.createElement('div');
  uiContainer.classList.add('ytaf-ui-container');
  uiContainer.style.display = 'none';
  uiContainer.style.visibility = 'hidden';
  uiContainer.setAttribute('tabindex', 0);
  uiContainer.addEventListener(
    'focus',
    (event) => {
      console.info('uiContainer focused!');
      const focusedElement = event.target;
      if (
        focusedElement &&
        focusedElement !== uiContainer &&
        focusedElement.tabIndex !== null &&
        focusedElement.tabIndex > 0
      ) {
        lastTabIndex = focusedElement.tabIndex;
        tabFocus[activeTab] = focusedElement.tabIndex;
        updateCounter(focusedElement);
        queueMenuItemScroll(focusedElement);
      }
    },
    true
  );
  uiContainer.addEventListener(
    'blur',
    () => console.info('uiContainer blured!'),
    true
  );

  // Key handling is done globally in the document handler to ensure a single
  // interception point and avoid duplicate handling across capture/bubble phases.

  const callbackConfig = (configName) => {
    return (newState) => {
      configWrite(configName, newState);
    };
  };

  // --- Layout (version B): tabs on the left, one page of options at a time.
  // Left/Right switch tabs, Up/Down move through the page, OK changes.
  const TABS = ['general', 'appearance', 'subtitles', 'sponsorblock', 'diagnostics'];
  const TAB_LABELS = {
    general: 'tabGeneral',
    appearance: 'tabAppearance',
    subtitles: 'tabSubtitles',
    sponsorblock: 'tabSponsorBlock',
    diagnostics: 'tabDiagnostics'
  };
  const pages = {};
  const tabElements = [];
  const tabFocus = {};
  let activeTab = 0;

  const divTitle = document.createElement('div');
  divTitle.classList.add('center');
  const titleRow = document.createElement('div');
  titleRow.classList.add('ytaf-title-row');
  const title = document.createElement('h1');
  title.textContent = text('title');
  const counter = document.createElement('div');
  counter.classList.add('ytaf-counter');
  titleRow.appendChild(title);
  titleRow.appendChild(counter);
  divTitle.appendChild(titleRow);
  const hint = document.createElement('div');
  hint.classList.add('small');
  hint.classList.add('ytaf-hint');
  hint.textContent = text('menuHint');
  divTitle.appendChild(hint);
  uiContainer.appendChild(divTitle);

  const tabsColumn = document.createElement('div');
  tabsColumn.classList.add('ytaf-tabs');
  TABS.forEach((name, index) => {
    const page = document.createElement('div');
    page.classList.add('ytaf-page');
    page.style.display = index === 0 ? 'block' : 'none';
    pages[name] = page;

    const tab = document.createElement('div');
    tab.classList.add('ytaf-tab');
    if (index === 0) tab.classList.add('ytaf-tab-active');
    tab.textContent = text(TAB_LABELS[name]);
    tabElements.push(tab);
    tabsColumn.appendChild(tab);
  });

  const addHint = (page, key) => {
    const note = document.createElement('div');
    note.classList.add('small');
    note.classList.add('ytaf-note');
    note.textContent = text(key);
    page.appendChild(note);
  };

  // General
  pages.general.appendChild(
    checkboxTools.add(
      '__adblock',
      text('adblock'),
      configRead('enableAdBlock'),
      callbackConfig('enableAdBlock')
    )
  );
  pages.general.appendChild(
    choiceTools.add(
      '__startup_page',
      text('startupPage'),
      configRead('startupPage'),
      [
        { value: 'home', label: text('startupPageHome') },
        { value: 'subscriptions', label: text('startupPageSubscriptions') },
        { value: 'shorts', label: text('startupPageShorts') },
        { value: 'library', label: text('startupPageLibrary') }
      ],
      callbackConfig('startupPage')
    )
  );
  pages.general.appendChild(
    choiceTools.add(
      '__quality_preference',
      text('qualityPreference'),
      configRead('qualityPreference'),
      [
        { value: 'auto', label: text('qualityAuto') },
        { value: 'max', label: text('qualityMax') },
        { value: '2160', label: '2160p' },
        { value: '1440', label: '1440p' },
        { value: '1080', label: '1080p' }
      ],
      callbackConfig('qualityPreference')
    )
  );
  pages.general.appendChild(
    checkboxTools.add(
      '__auto_login',
      text('autoLogin'),
      configRead('enableAutoLogin'),
      callbackConfig('enableAutoLogin')
    )
  );
  pages.general.appendChild(
    checkboxTools.add(
      '__return_youtube_dislike',
      text('ryd'),
      configRead('enableReturnYouTubeDislike'),
      callbackConfig('enableReturnYouTubeDislike')
    )
  );
  pages.general.appendChild(
    checkboxTools.add(
      '__shorts',
      text('shorts'),
      configRead('enableShorts'),
      callbackConfig('enableShorts')
    )
  );

  // Appearance (appearance.js, ported from foxi69/youtube-webos)
  // After a change, a toast says what the page shows (for bug reports).
  const showAppearanceDiagnostics = () => {
    setTimeout(() => {
      const line = appearanceDiagnostics();
      console.info('[ytaf appearance]', line);
      showNotification(line, 8000, 'yellow');
    }, 700);
  };
  const appearanceConfig = (configName) => (newState) => {
    configWrite(configName, newState);
    showAppearanceDiagnostics();
  };
  pages.appearance.appendChild(
    choiceTools.add(
      '__logo_style',
      text('logoStyle'),
      configRead('logoStyle'),
      LOGO_STYLES.map((value) => ({
        value,
        label: text('logoStyle_' + value)
      })),
      appearanceConfig('logoStyle')
    )
  );
  pages.appearance.appendChild(
    checkboxTools.add(
      '__oled_care',
      text('oledCare'),
      configRead('enableOledCareMode'),
      (newState) => {
        configWrite('enableOledCareMode', newState);
        if (isContainerOpen()) applyVisibleContainerStyles();
        showAppearanceDiagnostics();
      }
    )
  );
  pages.appearance.appendChild(
    choiceTools.add(
      '__video_shelf_opacity',
      text('videoShelfOpacity'),
      Number(configRead('videoShelfOpacity')),
      SHELF_OPACITY_STEPS.map((value) => ({ value, label: `${value}%` })),
      callbackConfig('videoShelfOpacity')
    )
  );
  pages.appearance.appendChild(
    choiceTools.add(
      '__ui_brightness',
      text('uiBrightness'),
      Number(configRead('uiBrightness')),
      UI_BRIGHTNESS_STEPS.map((value) => ({ value, label: `${value}%` })),
      callbackConfig('uiBrightness')
    )
  );

  // Subtitles (subtitles.js / subtitles-core.mjs: foxi69 + Nuvio's outline)
  const subtitleChoice = (id, key, configKey, values, label) =>
    pages.subtitles.appendChild(
      choiceTools.add(
        id,
        text(key),
        configRead(configKey),
        values.map((value) => ({ value, label: label(value) })),
        callbackConfig(configKey)
      )
    );
  subtitleChoice('__subtitle_text_color', 'subtitleTextColor', 'subtitleTextColor',
    Object.keys(TEXT_COLORS), (v) => text('color_' + v));
  subtitleChoice('__subtitle_outline', 'subtitleOutline', 'subtitleOutline',
    OUTLINE_STYLES, (v) => text('outline_' + v));
  subtitleChoice('__subtitle_outline_color', 'subtitleOutlineColor', 'subtitleOutlineColor',
    Object.keys(OUTLINE_COLORS), (v) => text('outlineColor_' + v));
  subtitleChoice('__subtitle_background', 'subtitleBackground', 'subtitleBackground',
    Object.keys(BACKGROUNDS), (v) => text('background_' + v));
  subtitleChoice('__subtitle_position', 'subtitlePosition', 'subtitlePosition',
    SUBTITLE_POSITIONS, (v) => text('subtitlePosition_' + v));
  subtitleChoice('__subtitle_delay', 'subtitleDelay', 'subtitleDelay',
    SUBTITLE_DELAYS, (v) =>
      subtitleDelayLabel(v, text('delayEarlier'), text('delayLater'), text('delayOff')));
  subtitleChoice('__subtitle_translate', 'subtitleTranslate', 'subtitleTranslateLang',
    Object.keys(TRANSLATE_LANGUAGES), (v) => (v === 'off' ? text('translateOff') : TRANSLATE_LANGUAGES[v]));
  subtitleChoice('__subtitles_at_start', 'subtitlesAtStart', 'subtitlesAtStart',
    SUBTITLES_AT_START, (v) => text('subtitlesAtStart_' + v));
  addHint(pages.subtitles, 'subtitlesHint');

  // SponsorBlock
  pages.sponsorblock.appendChild(
    checkboxTools.add(
      '__sponsorblock',
      text('sponsorblock'),
      configRead('enableSponsorBlock'),
      callbackConfig('enableSponsorBlock')
    )
  );
  const sponsorBlock = document.createElement('div');
  sponsorBlock.classList.add('blockquote');
  [
    ['__sponsorblock_sponsor', 'sponsor', 'enableSponsorBlockSponsor', 'sponsor'],
    ['__sponsorblock_intro', 'intro', 'enableSponsorBlockIntro', 'intro'],
    ['__sponsorblock_outro', 'outro', 'enableSponsorBlockOutro', 'outro'],
    ['__sponsorblock_interaction', 'interaction', 'enableSponsorBlockInteraction', 'interaction'],
    ['__sponsorblock_selfpromo', 'selfpromo', 'enableSponsorBlockSelfPromo', 'selfpromo'],
    ['__sponsorblock_music_offtopic', 'musicOfftopic', 'enableSponsorBlockMusicOfftopic', 'music_offtopic'],
    ['__sponsorblock_preview', 'preview', 'enableSponsorBlockPreview', 'preview'],
    ['__sponsorblock_filler', 'filler', 'enableSponsorBlockFiller', 'filler'],
    ['__sponsorblock_hook', 'hook', 'enableSponsorBlockHook', 'hook']
  ].forEach(([id, key, configKey, color]) => {
    sponsorBlock.appendChild(
      checkboxTools.add(
        id,
        text(key),
        configRead(configKey),
        callbackConfig(configKey),
        { color: sponsorBlockCategoryColors[color] }
      )
    );
  });
  pages.sponsorblock.appendChild(sponsorBlock);

  // Diagnostics: local-network log page (net-log.js)
  pages.diagnostics.appendChild(
    checkboxTools.add(
      '__network_log',
      text('networkLog'),
      configRead('enableNetworkLog'),
      (newState) => {
        configWrite('enableNetworkLog', newState);
        if (newState) onNetLogUrl((url) => showNotification(url, 8000, 'green'));
      }
    )
  );
  const networkLogUrl = document.createElement('div');
  networkLogUrl.classList.add('small');
  networkLogUrl.classList.add('ytaf-note');
  networkLogUrl.textContent = text('networkLogWaiting');
  onNetLogUrl((url) => {
    networkLogUrl.textContent = url;
  });
  pages.diagnostics.appendChild(networkLogUrl);

  // Edge test: a red line on the window's outermost pixels, a green one 10 px
  // in, with marks every 10 px from the left; shows where the app's picture
  // starts against the panel's edge (not kept across starts).
  let edgeFrame = null;
  pages.diagnostics.appendChild(
    checkboxTools.add('__edge_frame', text('edgeFrame'), false, (on) => {
      if (on && !edgeFrame) {
        edgeFrame = document.createElement('div');
        Object.assign(edgeFrame.style, {
          position: 'fixed', left: '0px', top: '0px', width: `${window.innerWidth}px`,
          height: `${window.innerHeight}px`, boxSizing: 'border-box', border: '2px solid #ff0000',
          pointerEvents: 'none', zIndex: '2147483646'
        });
        const inner = document.createElement('div');
        Object.assign(inner.style, {
          position: 'absolute', left: '8px', top: '8px', right: '8px', bottom: '8px',
          border: '2px solid #00ff00'
        });
        edgeFrame.appendChild(inner);
        for (let x = 0; x <= 60; x += 10) {
          const mark = document.createElement('div');
          Object.assign(mark.style, {
            position: 'absolute', left: `${x}px`, top: '45%', width: '1px', height: '10%',
            background: x % 50 === 0 ? '#ffff00' : '#ffffff'
          });
          edgeFrame.appendChild(mark);
        }
        (document.body || document.documentElement).appendChild(edgeFrame);
        console.info('[ytaf pointer] edge frame on: window ' + window.innerWidth + 'x' + window.innerHeight);
      } else if (!on && edgeFrame) {
        if (edgeFrame.parentNode) edgeFrame.parentNode.removeChild(edgeFrame);
        edgeFrame = null;
      }
    })
  );

  menuContent = document.createElement('div');
  menuContent.classList.add('ytaf-ui-content');
  menuContent.style.position = 'relative';
  menuContent.style.top = '0';
  TABS.forEach((name) => menuContent.appendChild(pages[name]));
  menuViewport = document.createElement('div');
  menuViewport.classList.add('ytaf-ui-viewport');
  menuViewport.style.position = 'relative';
  menuViewport.style.overflow = 'hidden';
  menuViewport.style.boxSizing = 'border-box';
  menuViewport.style.paddingLeft = '4px';
  menuViewport.style.paddingRight = '4px';
  menuViewport.appendChild(menuContent);

  const menuBody = document.createElement('div');
  menuBody.classList.add('ytaf-ui-body');
  menuBody.appendChild(tabsColumn);
  menuBody.appendChild(menuViewport);
  uiContainer.appendChild(menuBody);

  function updateCounter(item) {
    const items = getFocusableItems();
    const index = items.indexOf(item);
    counter.textContent =
      text(TAB_LABELS[TABS[activeTab]]) +
      (index >= 0 ? ` · ${index + 1}/${items.length}` : '');
  }

  function showTab(index) {
    activeTab = (index + TABS.length) % TABS.length;
    TABS.forEach((name, i) => {
      pages[name].style.display = i === activeTab ? 'block' : 'none';
      if (i === activeTab) tabElements[i].classList.add('ytaf-tab-active');
      else tabElements[i].classList.remove('ytaf-tab-active');
    });
    menuOffset = 0;
    menuContent.style.top = '0';
    currentFocusIndex = -1;
  }

  // --- Remote navigation ------------------------------------------------------
  // Three zones: 'content' (the page's rows), 'tabs' (the column on the left)
  // and 'picker' (the list a choice opens). Content: Up/Down rows, Left to the
  // tabs, OK toggles a switch or opens a choice's list (Right too). Tabs:
  // Up/Down change the page, Right or OK go into it. Picker: Up/Down (held:
  // fast), OK picks, Back or Left closes it unchanged.
  let menuZone = 'content';
  let picker = null;
  const PICKER_ROW = 50;

  function setZone(zone) {
    menuZone = zone;
    tabElements.forEach((tab, i) => {
      if (zone === 'tabs' && i === activeTab) tab.classList.add('ytaf-tab-focus');
      else tab.classList.remove('ytaf-tab-focus');
    });
    if (zone === 'tabs') {
      counter.textContent = text(TAB_LABELS[TABS[activeTab]]);
    }
  }

  function enterTabs() {
    const focused = document.activeElement;
    if (focused && pages[TABS[activeTab]].contains(focused)) {
      tabFocus[activeTab] = focused.tabIndex;
      if (typeof focused.blur === 'function') focused.blur();
    }
    uiContainer.focus();
    setZone('tabs');
  }

  function enterContent() {
    setZone('content');
    focusMenuItem(tabFocus[activeTab] || 0);
  }

  function pickerScroll() {
    if (!picker) return;
    const visible = Math.max(1, Math.floor(picker.viewport.clientHeight / PICKER_ROW));
    if (picker.index < picker.offset) picker.offset = picker.index;
    if (picker.index >= picker.offset + visible) picker.offset = picker.index - visible + 1;
    picker.offset = Math.max(0, Math.min(picker.offset, picker.rows.length - visible));
    picker.list.style.top = `${-picker.offset * PICKER_ROW}px`;
    picker.rows.forEach((row, i) => {
      if (i === picker.index) row.classList.add('ytaf-picker-hl');
      else row.classList.remove('ytaf-picker-hl');
    });
    picker.count.textContent = `${picker.index + 1}/${picker.rows.length}`;
  }

  function openPicker(name) {
    const control = document.getElementById(name);
    const state = choiceTools.get(name);
    if (!control || !state || !state.options.length) return;
    closePicker();
    const wrapper = control.parentElement;
    const label = wrapper && wrapper.querySelector('.desc');

    const box = document.createElement('div');
    box.classList.add('ytaf-picker');
    const head = document.createElement('div');
    head.classList.add('ytaf-picker-head');
    const headTitle = document.createElement('div');
    headTitle.classList.add('ytaf-picker-title');
    headTitle.textContent = label ? label.textContent : '';
    const count = document.createElement('div');
    count.classList.add('ytaf-picker-count');
    head.appendChild(headTitle);
    head.appendChild(count);
    box.appendChild(head);

    const viewport = document.createElement('div');
    viewport.classList.add('ytaf-picker-viewport');
    viewport.style.position = 'relative';
    viewport.style.overflow = 'hidden';
    const list = document.createElement('div');
    list.style.position = 'relative';
    list.style.top = '0';
    const rows = state.options.map((option) => {
      const row = document.createElement('div');
      row.classList.add('ytaf-picker-row');
      if (option.value === state.value) row.classList.add('ytaf-picker-current');
      row.style.height = `${PICKER_ROW}px`;
      row.style.lineHeight = `${PICKER_ROW}px`;
      row.textContent = option.label;
      list.appendChild(row);
      return row;
    });
    viewport.appendChild(list);
    box.appendChild(viewport);

    // Over the page column, as tall as the list needs (up to the page).
    const containerRect = uiContainer.getBoundingClientRect();
    const pageRect = menuViewport.getBoundingClientRect();
    const headHeight = 64;
    const listHeight = Math.min(
      rows.length * PICKER_ROW,
      Math.max(PICKER_ROW * 3, Math.floor((pageRect.height - headHeight - 24) / PICKER_ROW) * PICKER_ROW)
    );
    viewport.style.height = `${listHeight}px`;
    Object.assign(box.style, {
      position: 'absolute',
      left: `${Math.round(pageRect.left - containerRect.left + pageRect.width * 0.18)}px`,
      top: `${Math.round(pageRect.top - containerRect.top)}px`,
      width: `${Math.round(pageRect.width * 0.64)}px`,
      zIndex: '5',
      background: menuColors().picker
    });
    uiContainer.appendChild(box);

    const current = state.options.findIndex((option) => option.value === state.value);
    picker = { name, box, viewport, list, rows, count, options: state.options, index: Math.max(0, current), offset: 0 };
    setZone('picker');
    pickerScroll();
  }

  function closePicker() {
    if (!picker) return;
    if (picker.box.parentNode) picker.box.parentNode.removeChild(picker.box);
    const name = picker.name;
    picker = null;
    if (menuZone === 'picker') setZone('content');
    const control = document.getElementById(name);
    if (control && isContainerOpen()) {
      control.focus();
      updateCounter(control);
    }
  }

  function pickerChoose() {
    if (!picker) return;
    const option = picker.options[picker.index];
    const name = picker.name;
    closePicker();
    if (option) choiceTools.set(name, option.value);
  }

  choiceTools.setOpener((name) => {
    if (isContainerOpen()) openPicker(name);
  });

  /** A direction key while the menu is open (after the repeat filter). */
  function menuDirection(direction) {
    if (menuZone === 'picker' && picker) {
      if (direction === 'up' || direction === 'down') {
        const step = direction === 'down' ? 1 : -1;
        picker.index = (picker.index + step + picker.rows.length) % picker.rows.length;
        pickerScroll();
      } else if (direction === 'left') {
        closePicker();
      }
      return;
    }
    if (menuZone === 'tabs') {
      if (direction === 'up' || direction === 'down') {
        showTab(activeTab + (direction === 'down' ? 1 : -1));
        setZone('tabs');
      } else if (direction === 'right') {
        enterContent();
      }
      return;
    }
    if (direction === 'left') {
      enterTabs();
    } else if (direction === 'right') {
      const focused = document.activeElement;
      if (focused && focused.dataset && focused.dataset.ytafControl === 'choice') {
        openPicker(focused.id);
      }
    } else {
      queueDirectionMove(direction);
    }
  }

  /** OK in the tabs or the picker; false: the content row handles it. */
  function menuActivate() {
    if (menuZone === 'picker' && picker) {
      pickerChoose();
      return true;
    }
    if (menuZone === 'tabs') {
      enterContent();
      return true;
    }
    return false;
  }

  /** Back: closes the picker, then leaves the tabs; false closes the menu. */
  function menuBack() {
    if (menuZone === 'picker' && picker) {
      closePicker();
      return true;
    }
    return false;
  }

  tabElements.forEach((tab, i) => {
    tab.addEventListener('click', () => {
      closePicker();
      showTab(i);
      enterContent();
    });
  });

  (document.body || document.documentElement).appendChild(uiContainer);

  let latestFocus = null;
  let focusGuardFrame = null;
  let spatialNavigationState = null;

  function suspendSpatialNavigation() {
    const spatialNavigation =
      window.__spatialNavigation__ || (window.__spatialNavigation__ = {});
    spatialNavigationState = {
      target: spatialNavigation,
      hadKeyMode: Object.prototype.hasOwnProperty.call(spatialNavigation, 'keyMode'),
      keyMode: spatialNavigation.keyMode
    };
    spatialNavigation.keyMode = 'NONE';
  }

  function restoreSpatialNavigation() {
    if (!spatialNavigationState) return;

    const { target, hadKeyMode, keyMode } = spatialNavigationState;
    if (hadKeyMode) {
      target.keyMode = keyMode;
    } else {
      delete target.keyMode;
    }
    spatialNavigationState = null;
  }

  function isContainerOpen() {
    return uiContainer.style.display !== 'none' && uiContainer.style.visibility !== 'hidden';
  }

  function applyVisibleContainerStyles() {
    const colors = menuColors();
    if (colors.oled) uiContainer.classList.add('ytaf-menu-oled');
    else uiContainer.classList.remove('ytaf-menu-oled');
    Object.assign(uiContainer.style, {
      position: 'fixed',
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      left: '64px',
      top: '64px',
      right: 'auto',
      bottom: 'auto',
      width: '1080px',
      maxWidth: '90vw',
      height: '82vh',
      maxHeight: '82vh',
      boxSizing: 'border-box',
      overflow: 'hidden',
      zIndex: '2147483647',
      pointerEvents: 'auto',
      background: colors.background,
      color: '#ffffff',
      border: colors.border,
      borderRadius: '14px',
      padding: '24px 28px',
      fontSize: '22px',
      lineHeight: '1.25',
      transform: 'none',
      animation: 'none',
      boxShadow: colors.shadow
    });
    divTitle.style.background = 'transparent';
    divTitle.style.boxShadow = 'none';

    const bodyHeight = Math.max(
      0,
      uiContainer.clientHeight - 48 - divTitle.offsetHeight - 16
    );
    Object.assign(menuBody.style, {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'stretch',
      height: `${bodyHeight}px`
    });
    Object.assign(tabsColumn.style, {
      flex: '0 0 240px',
      width: '240px',
      height: `${bodyHeight}px`,
      boxSizing: 'border-box',
      background: colors.tabs,
      borderRadius: '10px',
      marginRight: '20px',
      padding: '8px'
    });
    menuViewport.style.flex = '1 1 auto';
    menuViewport.style.height = `${bodyHeight}px`;
  }

  function focusMenuItem(preferredTabIndex = lastTabIndex) {
    const focusableItems = getFocusableItems();

    let target = null;
    if (preferredTabIndex > 0) {
      target =
        focusableItems.find((item) => item.tabIndex === preferredTabIndex) ||
        focusableItems[0];
    } else {
      target = focusableItems[0];
    }

    if (target) {
      target.focus();
      queueMenuItemScroll(target);
      currentFocusIndex = focusableItems.indexOf(target);
      if (target.tabIndex !== null && target.tabIndex > 0) {
        lastTabIndex = target.tabIndex;
      }
      return true;
    }

    uiContainer.focus();
    return false;
  }

  function openContainer() {
    console.info('Container: Showing & Focusing!');
    latestFocus =
      document.activeElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    suspendSpatialNavigation();
    applyVisibleContainerStyles();
    menuOffset = 0;
    menuContent.style.top = '0';
    uiContainer.scrollTop = 0;

    showTab(activeTab);
    setZone('content');

    setTimeout(() => {
      focusMenuItem(tabFocus[activeTab] || 0);
    }, 0);
  }

  function menuHasFocus() {
    return Boolean(
      document.activeElement &&
      (document.activeElement === uiContainer || uiContainer.contains(document.activeElement))
    );
  }

  function captureMenuFocus() {
    if (!isContainerOpen() || menuHasFocus()) {
      return;
    }
    if (menuZone === 'tabs') {
      uiContainer.focus();
      return;
    }
    focusMenuItem();
  }

  function queueMenuFocusGuard() {
    if (!isContainerOpen() || focusGuardFrame !== null) return;

    focusGuardFrame = window.requestAnimationFrame(() => {
      focusGuardFrame = null;
      captureMenuFocus();
    });
  }

  function guardMenuFocus(evt) {
    if (
      isContainerOpen() &&
      evt.target &&
      evt.target !== uiContainer &&
      !uiContainer.contains(evt.target)
    ) {
      queueMenuFocusGuard();
    }
  }

  function closeContainer() {
    console.info('Container: Hiding!');
    if (menuScrollFrame !== null) {
      window.cancelAnimationFrame(menuScrollFrame);
      menuScrollFrame = null;
    }
    if (focusGuardFrame !== null) {
      window.cancelAnimationFrame(focusGuardFrame);
      focusGuardFrame = null;
    }
    if (directionMoveFrame !== null) {
      window.cancelAnimationFrame(directionMoveFrame);
      directionMoveFrame = null;
    }
    uiContainer.style.display = 'none';
    uiContainer.style.visibility = 'hidden';
    uiContainer.style.pointerEvents = 'none';
    heldDirection = null;
    closePicker();
    setZone('content');
    const menuFocus = document.activeElement;
    if (menuFocus && uiContainer.contains(menuFocus) && typeof menuFocus.blur === 'function') {
      menuFocus.blur();
    }
    restoreSpatialNavigation();

    const focusBeforeMenu = latestFocus;
    latestFocus = null;
    const restoreFocus = () => {
      if (
        focusBeforeMenu?.isConnected &&
        typeof focusBeforeMenu.focus === 'function' &&
        !uiContainer.contains(focusBeforeMenu)
      ) {
        focusBeforeMenu.focus();
      }
    };
    restoreFocus();
    // Some Cobalt versions update focus once more after the colour-key keydown.
    setTimeout(restoreFocus, 0);
  }

  const eventHandler = (evt) => {
    const menuOpen = isContainerOpen();
    const focusInsideMenu = menuOpen && menuHasFocus();
    const eventDirection = menuOpen ? getDirectionFromEvent(evt) : null;
    const isActivationKey =
      evt.key === 'Enter' ||
      evt.key === ' ' ||
      evt.code === 'Space' ||
      evt.keyCode === 13 ||
      evt.keyCode === 32 ||
      evt.which === 13 ||
      evt.which === 32;

    // Cobalt may send repeated presses without setting KeyboardEvent.repeat.
    // Keep the control latched until release, including during guide rerenders.
    if (isActivationKey && heldActivationControl) {
      const wrapper = heldActivationControl.parentElement;
      if (wrapper) {
        wrapper.dataset.ytafIgnoreClickUntil = String(Date.now() + 1000);
      }
      if (evt.type === 'keyup') heldActivationControl = null;
      evt.preventDefault();
      evt.stopPropagation();
      return false;
    }

    if (menuOpen && isActivationKey && evt.type !== 'keydown') {
      evt.preventDefault();
      evt.stopPropagation();
      return false;
    }

    if (evt.type === 'keyup' && eventDirection) {
      if (heldDirection === eventDirection) {
        heldDirection = null;
      }
      evt.preventDefault();
      evt.stopPropagation();
      return false;
    }

    if (evt.type === 'keydown' && menuOpen) {
      if (!focusInsideMenu) {
        evt.preventDefault();
        evt.stopPropagation();
        captureMenuFocus();
      }

      const direction = eventDirection;
      if (direction) {
        evt.preventDefault();
        evt.stopPropagation();
        const now = Date.now();
        if (heldDirection === direction) {
          // Held (repeats, with or without the repeat flag): Up/Down move on
          // after 400 ms, every 110 ms; Left/Right once per press.
          const vertical = direction === 'up' || direction === 'down';
          if (!vertical || now - heldDirectionAt < 400 || now - heldMoveAt < 110) {
            return false;
          }
        } else if (evt.repeat) {
          return false;
        } else {
          heldDirection = direction;
          heldDirectionAt = now;
        }
        heldMoveAt = now;
        menuDirection(direction);
        return false;
      }

      if (isActivationKey) {
        evt.preventDefault();
        evt.stopPropagation();
        if (evt.repeat) return false;
        if (menuActivate()) {
          heldActivationControl = document.activeElement || uiContainer;
          return false;
        }
        const focusedElement = document.querySelector(':focus');
        if (focusedElement && focusedElement.id) {
          heldActivationControl = focusedElement;
          // prevent the synthetic click from toggling again
          const wrapper = focusedElement.parentElement;
          if (wrapper) {
            wrapper.dataset.ytafIgnoreClickUntil = String(Date.now() + 1000);
          }
          if (focusedElement.dataset.ytafControl === 'choice') {
            openPicker(focusedElement.id);
          } else {
            checkboxTools.toggleCheck(focusedElement.id);
          }
        }
        return false;
      }

      if (evt.key === 'Escape' || evt.keyCode === 27 || evt.keyCode === 461 || evt.keyCode === 8) {
        evt.preventDefault();
        evt.stopPropagation();
        if (!menuBack()) closeContainer();
        return false;
      }
    }

    if (isGreenKey(evt)) {
      console.info('Taking over!');
      evt.preventDefault();
      evt.stopPropagation();
      const now = Date.now();
      if (evt.type === 'keydown' && !evt.repeat && now - lastGreenKeyAt > 350) {
        lastGreenKeyAt = now;
        if (!isContainerOpen()) {
          openContainer();
        } else {
          closeContainer();
        }
      }
      return false;
    }


    if (
      !menuOpen &&
      isSubtitleShortcut(evt) &&
      toggleSubtitles((state, trackName) => {
        const messageKey = {
          on: 'subtitleOn',
          off: 'subtitleOff',
          unavailable: 'subtitleUnavailable'
        }[state];
        let message = text(messageKey || 'subtitleUnavailable');
        if (state === 'on' && trackName) {
          message += ` (${trackName})`;
        }
        showNotification(message, 1800, 'green');
      })
    ) {
      evt.preventDefault();
      evt.stopPropagation();
      return false;
    }

    const playbackRateShortcut = getPlaybackRateShortcut(evt);
    if (
      evt.type === 'keydown' &&
      !evt.repeat &&
      !menuOpen &&
      playbackRateShortcut !== 0 &&
      adjustPlaybackRate(playbackRateShortcut)
    ) {
      evt.preventDefault();
      evt.stopPropagation();
      return false;
    } else if (
      evt.type === 'keydown' &&
      evt.charCode == 0 &&
      evt.keyCode == 187
    ) {
      // char '='
      if (!isContainerOpen()) {
        openContainer();
        evt.preventDefault();
        evt.stopPropagation();
      } else {
        closeContainer();
        evt.preventDefault();
        evt.stopPropagation();
      }
    }
    return true;
  };

  // Red, Green, Yellow, Blue
  // 403, 404, 405, 406
  // ---, 172, 170, 191
  document.addEventListener('keydown', eventHandler, true);
  document.addEventListener('keypress', eventHandler, true);
  document.addEventListener('keyup', eventHandler, true);
  // YouTube's visible player controls can reclaim focus after handling a key.
  // While our menu is open, keep focus modal and restore the last menu item.
  document.addEventListener('focus', guardMenuFocus, true);

  setTimeout(() => {
    showNotification(text('openHint'), 3000, 'green');
  }, 2000);
}

export function showNotification(text, time = 3000, variant = 'yellow') {
  console.info('Show notification: ' + text);
  if (!document.querySelector('.ytaf-notification-container')) {
    console.info('Adding notification container');
    const c = document.createElement('div');
    c.classList.add('ytaf-notification-container');
    document.body.appendChild(c);
    syncNotificationOled();
  }

  const elm = document.createElement('div');
  const elmInner = document.createElement('div');
  elmInner.textContent = text;
  elmInner.classList.add('message');
  elmInner.classList.add(`message-${variant}`);
  elmInner.classList.add('message-hidden');
  elm.appendChild(elmInner);
  const notificationContainer = document.querySelector('.ytaf-notification-container');
  if (!notificationContainer) return;
  notificationContainer.appendChild(elm);

  setTimeout(() => {
    elmInner.classList.remove('message-hidden');
  }, 100);
  setTimeout(() => {
    elmInner.classList.add('message-hidden');
    setTimeout(() => {
      if (elm.parentNode) elm.parentNode.removeChild(elm);
    }, 1000);
  }, time);
}
