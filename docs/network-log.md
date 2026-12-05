# Log on the local network

`http://<tv-ip>:8099/logyt` shows the app's log live, from a phone or a computer on the same network, the way Nuvio's
`logrede.c` does. The address is also shown at the bottom of the GREEN menu, under *Log on the local network*.

| Address | What |
|---|---|
| `/logyt` | The page: live, auto-scrolling, colour by level, pause, filter, download |
| `/logyt.txt` | The text; `?since=N` returns only lines after N (header `X-Next`) |
| `/logyt/info` | `{"port":8099,"urls":["http://192.168.0.167:8099/logyt"]}` |
| `POST /logyt/push` | Lines from the web app; accepted from `127.0.0.1` only |

## How it works

- **Native (`cobalt-platform/webos/arm/ytaf_log_server.cc`)**, started first thing in `main()`: stdout and stderr are
  copied into a buffer of the last 4000 lines (and still written where they went before), and an HTTP/1.0 server
  runs on its own thread on the first free port of 8099–8109. `YTAF_NETLOG=0` in the environment turns it off.
- **Web app (`webapp/src/net-log.js`)**: a gold Cobalt does not log JavaScript's console, so `console.*`, uncaught
  errors and rejected promises are sent in batches to `POST http://127.0.0.1:<port>/logyt/push`. Cobalt allows plain
  http to localhost in every build, and the CSP patch (`cobalt-patches/cobalt-23.lts.6.patch`) lists
  `http://127.0.0.1:*`. The switch in the menu (on by default) stops it. On a Cobalt without the server it gives up
  after a few tries.
- `[ytaf appearance]` lines report the logo and OLED-Care state 8 s and 30 s after start, after each change and on
  page changes: classes on `<html>`, every `ytlr-logo-entity` with its classes, inline style and computed
  visibility/opacity/display, the injected `<style>` elements and their rule counts.

## Privacy

Only the local network (10/8, 172.16/12, 192.168/16, 169.254/16) and the TV itself may connect. Every line is cleaned
before it is stored: values of key/token/password/signature/cookie parameters, `Authorization`/`Cookie` headers and
`Bearer` tokens become `…`, and runs of 40+ letters and digits are cut. Nothing is written to storage; the buffer is
in memory and goes with the app.

## Building

The server is native code, so it needs a new Cobalt runtime: run **Build starterless Cobalt** on the branch, then
**Package starterless IPK** with that run's ID. A web app-only repack on an older runtime keeps working without the
page.

Tests: `scripts/test-ytaf-log-server.cc` (CI, with ASan/UBSan) and `webapp/test/net-log.test.mjs`.
