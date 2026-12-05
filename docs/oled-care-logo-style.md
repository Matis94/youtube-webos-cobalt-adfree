# OLED care and YouTube logo options (port from foxi69/youtube-webos)

Ported from [foxi69/youtube-webos](https://github.com/foxi69/youtube-webos) (YouTube Foxtended), commit `0260b2d`
(2026-12-03). Code: `webapp/src/appearance.js`. Settings: GREEN → *Appearance (OLED)*.

| Setting | Config key | Default | foxi69 source |
|---|---|---|---|
| YouTube logo: Default / Premium / Hidden | `logoStyle` | `default` | `src/logo-style.js`, hidden rule in `initGlobalStyles()` (`src/ui.js`) |
| OLED-Care mode (true black UI) | `enableOledCareMode` | off | `applyOledMode()` + `initGlobalStyles()` (`src/ui.js`) |
| Video shelf opacity (100/75/50/25/0 %) | `videoShelfOpacity` | 100 | `syncOledShelfOpacity()` (`src/ui.js`) |
| UI brightness (100…40 %), never dims the video | `uiBrightness` | 100 | `syncUiBrightness()` (`src/ui.js`) |
| RED button: OLED black overlay | `enableOledBlackOverlayKey` | on | `oled_toggle` action (`src/ui.js`) |

## App icon and title

Also from foxi69: `assets/icon.png` (80×80) and `assets/largeIcon.png` (130×130), the YouTube logo on white, with
`iconColor` `#FFFFFF` and the title spelled `YouTube` in `starterless-cobalt/appinfo.json` (was `Youtube`,
`#173f5f`). The starterless packaging copies only these two icons. The legacy Makefile path (`mediumLargeIcon`,
`extraLargeIcon`, `bgImage`, splash…) is unchanged: foxi69 has no images in those sizes.

## Checked against the YouTube TV bundle Cobalt gets

On 2026-12-05 the full YouTube TV app (base, main and all 838 lazy modules, JS and CSS) was downloaded twice: with a
webOS Cobalt 23 user agent and with the webOS browser one that foxi69 runs under. Findings:

- **Same class names** in both: every foxi69 selector that exists in one exists in the other. `ytLrGuideResponseMask`,
  `ytLrAnimatedOverlayContainer` and `ytLrGuideResponseGradient` exist in neither (left from older YouTube versions);
  they match nothing and are harmless.
- **Different stylesheets**: Cobalt gets CSS variant `L.CO`, the browser `L.W`. Where that changes what black covers,
  the port follows the Cobalt one:
  - `.DnwJH` (entity metadata): no background on Cobalt (`#0f0f0f` in `L.W`). Painting it would add a black box.
    **Left out.**
  - `.tVp1L` (`ytlr-paid-content-overlay-renderer`): `rgba(0,0,0,0.6)` on Cobalt, opaque in `L.W`. **Left out**, it
    is already black and stays translucent over the video.
  - `.hsdF6b` (the fade beside the left menu): a gradient on Cobalt, solid in `L.W`. A background colour would make
    the fade solid over the first column of tiles. **Gradient kept**, ending in `#000`.
- **YouTube's own transparent states are kept**: `.WEB_PAGE_TYPE_WATCH #container`, `.app-quality-root .QyMBZc
  .geClSe`, `.XrAkQ.RAE3Re .AmQJbe`. OLED-Care never paints where YouTube paints nothing.
- **What each painted element is**, from YouTube's code: `#container` app root (`#0f0f0f`), `.geClSe` left menu
  backdrop (`#0f0f0f`), `.ZghAqf` player controls state (`#0f0f0f`), `.RAE3Re .AmQJbe` watch side panel card
  (`#181818`), `.qRdzpd.stQChb .TYE3Ed` two-column page's left column (`#0f0f0f`), `.k82tDb` "Up next" autoplay
  overlay (`#0f0f0f`), `.iha0pc` player fade layer (colour only). Three add black where YouTube has none, by foxi69's
  design: `ytlr-surface-page` (page surface; hides YouTube's large background image), `.p0DeOc` (that image /
  audio-only artwork, in the player, under the video) and `.Jx9xPc` (backdrop under the player's lower row,
  adjustable). **None of them is drawn over tiles**: thumbnails and text are their children or later siblings.
- **Logo**: `ytlr-logo-entity` exists, the wordmark files are `youtube/wordmark/` and
  `premium/wordmark_truncated/fullcolor_white_57_2x_v2.png`, widths 162/16 = 10.125rem and 172/16 = 10.75rem, and the
  `left` values are 80rem − width − 3.5rem, as in foxi69.
- **Every CSS feature used** (`!important`, `visibility:hidden`, `linear-gradient(to left…)`, `rgba()`, `rgb()`,
  `position:fixed`, `pointer-events:none`, `url()`) appears in YouTube's own Cobalt stylesheet; `var(--…)` appears
  nowhere in it and is not used here.
- **z-index**: YouTube's highest on Cobalt is 1001 (a Nintendo Switch-only layer); the black overlay is at 11000, under
  the notifications (12000) and the menu.

## What changed for Cobalt

- **Rules live in `adblockMain.css`**, generated from `appearance.js` into `webapp/src/appearance.generated.css`
  by `scripts/gen-appearance-css.mjs` (run by `npm run build`; a test checks it is current). Measured on a TV through
  the log page: Cobalt applies rules from that stylesheet file (html- or body-gated) and inline styles, but **no
  rule from a `<style>` element created by script**, however it is filled. The first builds of this port injected
  their rules that way, which is why the logo stayed and OLED-Care changed nothing.
- **No `var()`, no `classList.toggle(cls, force)`**. Shelf opacity is one class per step of the menu control, since
  the file cannot hold a computed value.
- **Previews**: foxi69 finds what covers a tile preview with `document.elementsFromPoint`, which Cobalt does not
  offer, and YouTube places the preview player with a `transform` (`#player-container > .aeeFdf`). Instead, while a
  video plays on a browse page, `html.oled-theme-active` is taken off, so YouTube's own look (under which previews
  already show on Cobalt) is in force for exactly that long; the UI goes from `#000` to YouTube's `#0f0f0f` during a
  preview. To keep it black all the time, turn previews off in YouTube's own settings.
- **The settings menu** is styled inline in this project, so OLED-Care switches its background to `#000` through
  `menuColors()`. Notifications get `.oled-care`.
- **RED is keyCode 403 only** (foxi69 also takes 166, which is `kSbKeyBrowserBack` in Starboard), with the same
  350 ms debounce as GREEN, because Cobalt can repeat a held key without `KeyboardEvent.repeat`. With the switch off,
  RED goes to YouTube untouched.
- The blackout hides SponsorBlock's seek-bar markers (`visibility`), since they carry an inline z-index far above
  any overlay. Opening the menu ends the blackout, as in foxi69. Every 30 minutes two synthetic Up presses keep
  "Are you still watching?" away (the same synthetic-key method auto-login already uses on Cobalt).
- Not ported: foxi69's panel themes (Fox/Blue/Red), its logo images in the settings panel, the clock, and
  Audio-Only Mode (it rewrites player responses and depends on foxi69's playback-speed state).

## Testing on a TV

1. Logo: each of Default / Premium / Hidden, on Home, after "Who's watching", after resuming the app from the
   background. The wordmark must be aligned, not just swapped.
2. OLED-Care on: Home, Subscriptions, search, a channel page, the left menu open, and the player's info panels.
   No grey backgrounds should be left, and the focus ring should be light grey.
3. OLED-Care on with video previews: the preview picture shows (not just its sound) while the UI is briefly
   YouTube's dark grey, and black again once it stops. Press Back from a video: if it keeps playing behind Home, the
   UI stays grey until it stops.
4. Shelf opacity 100 → 0 with OLED-Care on: the backdrop under the video rows fades out.
5. UI brightness 60 %: the browse UI dims, the watch page and Shorts do not, and the GREEN menu and toasts stay
   bright.
6. RED during a video: black screen, sound continues, toast readable, no SponsorBlock markers visible. RED again
   or GREEN ends it. Holding RED toggles only once.
