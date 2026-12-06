# Subtitles

The settings are under GREEN → **Subtitles**.

| Option | Values | How it works |
| --- | --- | --- |
| Text colour | YouTube's, White, Light grey (`#d9d9d9`), Grey (`#b3b3b3`), Dark grey (`#8c8c8c`), Yellow (`#ffde30`), Orange (`#ffa500`), Red (`#ff5050`), Light red (`#ff6b6b`) | `color` on `span.ytp-caption-segment` |
| Outline | YouTube's, Outline (soft), Outline (sharp), Outline (bold) | `text-shadow` on each caption line (see below) |
| Outline colour | Black | |
| Background | YouTube's, None, Black 50/75/100% | line background; None also clears the caption window |
| Opacity | 100% … 5% in 5% steps | `opacity` on `span.ytp-caption-segment` (foxi69 Youtube-test) |
| Subtitle position | Default, Higher (−8vh), Highest (−16vh) | caption windows lifted (foxi69) |
| Subtitle delay | 2 s earlier … 2 s later | each event of the `json3` (`pb3`) track moved in `JSON.parse` (foxi69) |
| Auto-translate subtitles | Off, or a language | the language pinned first in YouTube's Auto-translate list; a "(auto-translated)" track added when the video has none in it (foxi69) |
| Subtitles when a video starts | YouTube's choice, Off, Translated | the player response's default track and initial state |

YouTube's own caption style (font, size) set in YouTube's subtitle settings is
kept: its localStorage record (`yt-player-caption-display-settings`) gets a new
expiration and a copy in our settings (from foxi69 / TizenTube).

## The three outlines

* **Outline (soft)** is Stremio's look (Nuvio `text.c` *sombraSuave*): 8 shadows at
  ±2.25 px (1080p) blurred 2.25 px. With Black it uses `#222222`, as in Nuvio.
* **Outline (sharp)** is Nuvio Smart TV's edge (Nuvio `text.c` *bordaNitida* /
  *contornoNitido*): the glyph grown by a 2 px disk at 1080p, with no blur.
  Each whole-pixel offset in the disk gets coverage `r + 1 − distance`, like
  Nuvio's mask, so the corners stay round. With Black it is pure `#000000`.
* **Outline (bold)** is ytnative's outline (danzig666/ytnative
  `draw_caption_styled`): the glyph copied 8 times at ±2.75 px (1080p), no
  blur, black at 0.92 opacity. Thicker than the other two; its diagonals reach
  further than its sides.

On a 720p window (`innerHeight` ≤ 800) all three are scaled by 2/3.

Cobalt only applies rules from the stylesheet file, so every look is a static
rule in `appearance.generated.css`, gated by a class on `<html>`
(`ytaf-subs-*`). The rules use `!important` because the player styles each
caption line inline.

Delay and translation apply to the next subtitles loaded (turn them off and
on, or open another video).

## Log lines

`[ytaf subtitles] start: classes=… style=… delay=… translate=… atStart=… viewport=WxH`,
`[ytaf subtitles] classes=…` after a change, `delay N ms on M lines` and
`player response: translate=… atStart=…` from the preload hook.

## Menu navigation (GREEN)

Up/Down move through the options (held: they keep moving), OK switches a
toggle or opens the list of a choice (Right too). In the list, Up/Down pick,
OK confirms, Back or Left closes it unchanged. Left goes to the tabs; there
Up/Down change the page and Right/OK go back into it. Back closes the menu.
