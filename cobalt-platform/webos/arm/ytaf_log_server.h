// Copyright 2026 The YTAF Authors. All Rights Reserved.
//
// Local-network log page: http://<tv-ip>:8099/logyt (see
// ytaf_log_server_core.h for the rules).

#ifndef STARBOARD_WEBOS_ARM_YTAF_LOG_SERVER_H_
#define STARBOARD_WEBOS_ARM_YTAF_LOG_SERVER_H_

namespace starboard {
namespace webos {

// Copies stdout and stderr into the log buffer (still writing them where
// they went before) and starts the HTTP server on its own thread. Safe to
// call once, early in main(); a failure only logs and leaves the app as is.
// YTAF_NETLOG=0 in the environment turns it off.
void StartYtafLogServer();

// For a process of its own (tools/ytaf-launcher): serves the page and copies
// what arrives on read_fd into the buffer and on to original_fd, until
// read_fd reaches its end. Returns false when no port was free.
bool RunYtafLogDaemon(int read_fd, int original_fd);

}  // namespace webos
}  // namespace starboard

#endif  // STARBOARD_WEBOS_ARM_YTAF_LOG_SERVER_H_
