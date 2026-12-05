# Log on the local network

`http://<tv-ip>:8100/logyt` shows the app's log live, from a phone or a computer on the same network, the way Nuvio's
`logrede.c` does. The address is also shown at the bottom of the GREEN menu, under *Log on the local network*.

| Address | What |
|---|---|
| `/logyt` | The page: live, auto-scrolling, colour by level, pause, filter, download |
| `/logyt.txt` | The text; `?since=N` returns only lines after N (header `X-Next`) |
| `/logyt/info` | `{"port":8100,"urls":["http://192.168.0.167:8100/logyt"]}` |
| `POST /logyt/push` | Lines from the web app; accepted from `127.0.0.1` only |

Ports 8100–8109 (the first free one), never 8099: that is Nuvio's log page, and YouTube stays running in the
background on webOS, so it would hold Nuvio's port. `/log` on this server says where Nuvio's log is.

## How it works

- **Native (`cobalt-platform/webos/arm/ytaf_log_server.cc`)**, started first thing in `main()`: follows Cobalt's log
  file `/tmp/cobalt-starterless.log` (where `main.cc` sends stdout/stderr) from this run's first line into a buffer
  of the last 4000 lines, and runs an HTTP/1.0 server on its own thread on the first free port of 8100–8109.
  `YTAF_NETLOG=0` in the environment turns it off.
- **Web app (`webapp/src/net-log.js`)**: a gold Cobalt does not log JavaScript's console, so `console.*`, uncaught
  errors and rejected promises are sent in batches to `POST http://127.0.0.1:<port>/logyt/push`. Cobalt allows plain
  http to localhost in every build, YouTube's own CSP for Cobalt already lists `http://127.0.0.1:*`, and the CSP
  patch (`cobalt-patches/cobalt-23.lts.6.patch`) adds it too. The switch in the menu (on by default) stops it. On a Cobalt without the server it gives up
  after a few tries.
- `[ytaf appearance]` lines report the logo and OLED-Care state 8 s and 30 s after start, after each change and on
  page changes: classes on `<html>`, every `ytlr-logo-entity` with its classes, inline style and computed
  visibility/opacity/display, the injected `<style>` elements and their rule counts.

## On an existing runtime: libytaflog.so

Until a Cobalt runtime with the server is built, `tools/ytaf-log-preload` gives the same page on the current one.
`scripts/repack-release-ipk.py --preload-lib` puts `libytaflog.so` in the app's `lib/` (the cobalt binary's RPATH
is `$ORIGIN/lib`) and adds it to cobalt's `DT_NEEDED` with patchelf. The dynamic loader then runs its constructor
before Cobalt's `main()`, inside Cobalt's own process, which starts the same `ytaf_log_server.cc`. `main` in
`appinfo.json`, the process and its executable path do not change.

Build it with `scripts/build-ytaf-log-preload.sh`: ARMv7 with the runtime's soft-float ABI, linked to the app's own
`libstdc++`, and checked to need no glibc symbol newer than the runtime does (it needs `GLIBC_2.4`; the runtime
needs up to `GLIBC_2.12`). That is why the server uses `gettimeofday`, `lseek`, `sigprocmask`, `SOCK_CLOEXEC` and its
own number parsing, and the library is built with 32-bit `time_t` and no fortify.

A launcher as `main` that `exec`s cobalt does **not** work: the app closes at once on a TV. webOS ties an app's
Luna permissions to the executable that `main` names, so a process that becomes `cobalt` after starting as
something else cannot register with the application manager.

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
