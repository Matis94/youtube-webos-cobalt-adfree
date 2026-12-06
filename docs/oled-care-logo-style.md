# Appearance and OLED-Care

Press GREEN and open **Appearance**.

| Setting | Values | Default |
|---|---|---|
| YouTube logo | Default, Premium, Hidden | Default |
| OLED-Care | Off, On | Off |
| Video shelf opacity | 100%, 75%, 50%, 25%, 0% | 100% |
| UI brightness | 100% down to 40% in steps of 10% | 100% |

OLED-Care extends the existing pure-black theme. The `oledBlackTheme` setting
keeps its saved value. The shelf option adjusts the backdrop below video rows
with OLED-Care on. UI brightness applies to browsing and turns off during
playback, Shorts, and playing tile previews.

The base theme handles tile previews by clearing the browse and search surfaces
above the video. The extra OLED styles pause during a preview so those surfaces
stay transparent. Outside previews the extended styles also darken large opaque
grey panels and the fades on channel pages. YouTube's translucent scrims
keep their original opacity.

The logo, OLED options and the two app icons were adapted from
[foxi69/youtube-webos](https://github.com/foxi69/youtube-webos) at `0260b2d`.
The starterless package uses the title **YouTube** and a white background
for both icons.

The Cobalt web app loads `src/appearance.generated.css` through
`adblockMain.css`. Running `npm run build` regenerates it from the appearance
and subtitle rules. CSS rules use classes on `<html>` that remain in place when
YouTube changes pages.

## YouTube playback settings

On the Watch page, opening YouTube's playback settings keeps the current
video geometry while the settings panel opens. The change applies at the
point where the overlay stage opens the settings and their submenus. Other
native overlays keep their normal layout. The OLED colors for the small
player still apply on pages where YouTube uses that layout.
