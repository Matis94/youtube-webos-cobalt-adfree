// Copyright 2026 The YTAF Authors. All Rights Reserved.
//
// Local-network log page: http://<tv-ip>:8099/logyt (see
// ytaf_log_server_core.h for the rules).

#ifndef STARBOARD_WEBOS_ARM_YTAF_LOG_SERVER_H_
#define STARBOARD_WEBOS_ARM_YTAF_LOG_SERVER_H_

namespace starboard {
namespace webos {

// Starts the HTTP server and a reader that follows Cobalt's log file
// (/tmp/cobalt-starterless.log, where main.cc sends stdout/stderr), each on a
// thread of its own. Safe to call once, early in main(); a failure leaves the
// app as is. YTAF_NETLOG=0 in the environment turns it off.
void StartYtafLogServer();

// For a process of its own (tools/ytaf-launcher): the same, on the calling
// thread, until the process is ended, following the log file from byte
// log_start (its size before Cobalt started; -1: its size now). Returns false
// when no port was free.
bool RunYtafLogDaemon(long long log_start);

// The log file's size now: taken by the launcher before Cobalt starts.
long long YtafLogFileSizeNow();

}  // namespace webos
}  // namespace starboard

#endif  // STARBOARD_WEBOS_ARM_YTAF_LOG_SERVER_H_
