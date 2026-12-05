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

- **Native (`cobalt-platform/webos/arm/ytaf_log_server.cc`)**, started first thing in `main()`: follows Cobalt's log
  file `/tmp/cobalt-starterless.log` (where `main.cc` sends stdout/stderr) from this run's first line into a buffer
  of the last 4000 lines, and runs an HTTP/1.0 server on its own thread on the first free port of 8099–8109.
  `YTAF_NETLOG=0` in the environment turns it off.
- **Web app (`webapp/src/net-log.js`)**: a gold Cobalt does not log JavaScript's console, so `console.*`, uncaught
  errors and rejected promises are sent in batches to `POST http://127.0.0.1:<port>/logyt/push`. Cobalt allows plain
  http to localhost in every build, YouTube's own CSP for Cobalt already lists `http://127.0.0.1:*`, and the CSP
  patch (`cobalt-patches/cobalt-23.lts.6.patch`) adds it too. The switch in the menu (on by default) stops it. On a Cobalt without the server it gives up
  after a few tries.
- `[ytaf appearance]` lines report the logo and OLED-Care state 8 s and 30 s after start, after each change and on
  page changes: classes on `<html>`, every `ytlr-logo-entity` with its classes, inline style and computed
  visibility/opacity/display, the injected `<style>` elements and their rule counts.

## On an existing runtime: ytaf-launcher

Until a Cobalt runtime with the server is built, `tools/ytaf-launcher` gives the same page on the current one:
`appinfo.json`'s `main` points to it, it forks the log server (the same `ytaf_log_server.cc`) and then `exec`s
`./cobalt` with the same arguments, file descriptors and signal state, so webOS keeps the PID it launched and
nothing else changes for Cobalt. The child detaches from the app's stdio, follows the log file and ends with
Cobalt. Build it with `scripts/build-ytaf-launcher.sh` (static ARMv7, soft-float ABI)
and add it with `scripts/repack-release-ipk.py`. With the built-in server, the launcher is not needed: the second
server finds 8099 taken and the web app talks to the first one that answers.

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
