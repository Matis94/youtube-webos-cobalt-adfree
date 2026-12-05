// ytaf-launcher: the local-network log page (http://<tv-ip>:8099/logyt) on
// a Cobalt runtime that was built without it.
//
// appinfo.json's "main" points here. The launcher forks once and changes
// nothing else in the process that becomes Cobalt:
//   - the parent execs ./cobalt at once, with the same arguments,
//     environment, file descriptors and signal state, so webOS keeps the PID
//     it launched and Cobalt starts exactly as with "main": "cobalt";
//   - the child detaches from the app's stdin/stdout/stderr, serves the page
//     (cobalt-platform/webos/arm/ytaf_log_server.cc) and follows Cobalt's log
//     file, until Cobalt exits (PR_SET_PDEATHSIG) or it loses its parent.
// Anything that fails only skips the log page. YTAF_NETLOG=0 skips it too.

#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <sys/prctl.h>
#include <unistd.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <thread>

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

void DetachStdio() {
  const int null_fd = open("/dev/null", O_RDWR);
  if (null_fd < 0) return;
  dup2(null_fd, STDIN_FILENO);
  dup2(null_fd, STDOUT_FILENO);
  dup2(null_fd, STDERR_FILENO);
  if (null_fd > STDERR_FILENO) close(null_fd);
}

[[noreturn]] void RunChild(pid_t parent, long long log_start) {
  prctl(PR_SET_PDEATHSIG, SIGTERM);
  if (getppid() != parent) _exit(0);
  DetachStdio();
  signal(SIGPIPE, SIG_IGN);
  // Belt and braces next to PDEATHSIG: gone once the parent is.
  std::thread([parent] {
    while (getppid() == parent) sleep(2);
    _exit(0);
  }).detach();
  starboard::webos::RunYtafLogDaemon(log_start);
  _exit(0);
}

}  // namespace

int main(int argc, char** argv) {
  (void)argc;
  const std::string cobalt = CobaltPath(argv[0]);
  const char* env = std::getenv("YTAF_NETLOG");
  if (!(env && std::strcmp(env, "0") == 0)) {
    // Where this run's lines will start, taken before Cobalt can write any.
    const long long log_start = starboard::webos::YtafLogFileSizeNow();
    const pid_t parent = getpid();
    const pid_t pid = fork();
    if (pid == 0) RunChild(parent, log_start);
  }
  ExecCobalt(cobalt, argv);
}
