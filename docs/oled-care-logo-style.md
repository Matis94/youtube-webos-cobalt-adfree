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

## What changed for Cobalt

- **Rules are injected from JS** (`<style id="ytaf-logo-style">`, `ytaf-oled-style`, `ytaf-oled-opacity`,
  `ytaf-appearance-own-ui`). The Cobalt patch appends `adblockMain.css` only on the page load event, too late for
  the first header paint.
- **Cobalt CSS/DOM subset:** no `var()`, no `:not()`, no `classList.toggle(cls, force)`. A `<style>` is replaced,
  never edited in place. A test checks the generated CSS for `var(` and `:not(`.
- **Preview guard instead of "Fix Black Tile Previews".** foxi69 finds what covers a tile preview with
  `document.elementsFromPoint`, which Cobalt does not offer. Here only the backgrounds OLED-Care itself painted black
  can cover a preview, so while a video plays on a browse page, those of them over the middle of the video (and not
  containing it) get `ytaf-oled-clear` and go transparent. They are black again when the preview stops.
- **The settings menu** is styled inline in this project, so OLED-Care switches its background to `#000` through
  `menuColors()` instead of foxi69's `.oled-care` panel CSS. Notifications get `.oled-care`.
- **RED (403, also 166)** has the same 350 ms debounce as GREEN, because Cobalt can repeat a held key without
  `KeyboardEvent.repeat`. With the switch off, RED goes to YouTube untouched.
- The blackout hides SponsorBlock's seek-bar markers (`visibility`), since they carry an inline z-index far above
  any overlay. Opening the menu ends the blackout, as in foxi69. Every 30 minutes two synthetic Up presses keep
  "Are you still watching?" away.
- Not ported: foxi69's panel themes (Fox/Blue/Red), its logo images in the settings panel, the clock, and
  Audio-Only Mode (it rewrites player responses and depends on foxi69's playback-speed state).

The obfuscated YouTube class names (`.geClSe`, `.AmQJbe`, `.Jx9xPc`…) are taken from foxi69 as is. Cobalt loads
the same leanback bundle (the RYD code of both projects uses the same `.rznqCe`/`.Ph2lNb`), and the names go stale
in both projects when YouTube renames them.

## Testing on a TV

1. Logo: each of Default / Premium / Hidden, on Home, after "Who's watching", after resuming the app from the
   background. The wordmark must be aligned, not just swapped.
2. OLED-Care on: Home, Subscriptions, search, a channel page, the left menu open, and the player's info panels.
   No grey backgrounds should be left, and the focus ring should be light grey.
3. OLED-Care on with video previews: the preview picture shows (not just its sound), and the page is black again
   once it stops.
4. Shelf opacity 100 → 0 with OLED-Care on: the backdrop under the video rows fades out.
5. UI brightness 60 %: the browse UI dims, the watch page and Shorts do not, and the GREEN menu and toasts stay
   bright.
6. RED during a video: black screen, sound continues, toast readable, no SponsorBlock markers visible. RED again
   or GREEN ends it. Holding RED toggles only once.
