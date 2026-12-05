// libytaflog.so: the local-network log page (http://<tv-ip>:8099/logyt)
// inside a Cobalt runtime that was built without it.
//
// scripts/repack-release-ipk.py puts this library in the app's lib/ (the
// cobalt binary's RPATH is $ORIGIN/lib) and adds it to cobalt's DT_NEEDED
// with patchelf. The dynamic loader runs this constructor before Cobalt's
// main(), in Cobalt's own process: appinfo's "main", the process and its
// executable path stay exactly as they were (webOS ties the app's Luna
// permissions to that path, which is why a launcher could not work).

#include "starboard/webos/arm/ytaf_log_server.h"

__attribute__((constructor)) static void YtafLogPreloadStart() {
  starboard::webos::StartYtafLogServer();
}
