// ytaf-launcher: the local-network log page (http://<tv-ip>:8099/logyt) on
// a Cobalt runtime that was built without it.
//
// appinfo.json's "main" points here. The launcher forks once:
//   - the child serves the page (cobalt-platform/webos/arm/ytaf_log_server.cc)
//     and copies Cobalt's stdout/stderr into it, until Cobalt's end of the
//     pipe closes (or, with PR_SET_PDEATHSIG, Cobalt exits);
//   - the parent execs ./cobalt with the same arguments and environment, so
//     webOS keeps the PID it launched: lifecycle, relaunch and close are
//     exactly as with "main": "cobalt".
// Anything that fails only skips the log page; Cobalt is always started.
// YTAF_NETLOG=0 skips it too.

#include <errno.h>
#include <limits.h>
#include <signal.h>
#include <sys/prctl.h>
#include <unistd.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

#include "starboard/webos/arm/ytaf_log_server.h"

namespace {

std::string CobaltPath(const char* argv0) {
  char exe[PATH_MAX];
  const ssize_t n = readlink("/proc/self/exe", exe, sizeof(exe) - 1);
  std::string self = n > 0 ? std::string(exe, static_cast<size_t>(n)) : std::string(argv0);
  const size_t slash = self.rfind('/');
  return (slash == std::string::npos ? std::string(".") : self.substr(0, slash)) + "/cobalt";
}

[[noreturn]] void ExecCobalt(const std::string& cobalt, char** argv) {
  argv[0] = const_cast<char*>(cobalt.c_str());
  execv(cobalt.c_str(), argv);
  std::fprintf(stderr, "[YTAF] launcher: cannot start %s: %s\n", cobalt.c_str(), std::strerror(errno));
  _exit(127);
}

}  // namespace

int main(int argc, char** argv) {
  (void)argc;
  const std::string cobalt = CobaltPath(argv[0]);
  // Writes to a closed pipe return EPIPE instead of ending Cobalt.
  signal(SIGPIPE, SIG_IGN);

  const char* env = std::getenv("YTAF_NETLOG");
  if (env && std::strcmp(env, "0") == 0) ExecCobalt(cobalt, argv);

  int fds[2];
  if (pipe(fds) != 0) ExecCobalt(cobalt, argv);
  const int original = dup(STDERR_FILENO);
  const pid_t parent = getpid();
  const pid_t pid = fork();
  if (pid < 0) {
    close(fds[0]);
    close(fds[1]);
    if (original >= 0) close(original);
    ExecCobalt(cobalt, argv);
  }
  if (pid == 0) {
    // The log server. Ends with Cobalt.
    prctl(PR_SET_PDEATHSIG, SIGTERM);
    if (getppid() != parent) _exit(0);
    close(fds[1]);
    close(STDIN_FILENO);
    starboard::webos::RunYtafLogDaemon(fds[0], original);
    _exit(0);
  }
  // Cobalt, with stdout/stderr into the pipe.
  close(fds[0]);
  if (original >= 0) close(original);
  std::fflush(stdout);
  std::fflush(stderr);
  if (dup2(fds[1], STDOUT_FILENO) >= 0) dup2(fds[1], STDERR_FILENO);
  close(fds[1]);
  ExecCobalt(cobalt, argv);
}
