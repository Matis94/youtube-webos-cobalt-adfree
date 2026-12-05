// Copyright 2026 The YTAF Authors. All Rights Reserved.
//
// Local-network log page: http://<tv-ip>:8100/logyt, modelled on Nuvio's
// logrede.c. Two threads of its own, never the renderer's:
//
//   - a reader that copies everything written to stdout/stderr (Starboard's
//     SbLog, the [YTAF] lines) into the buffer and on to where it went;
//   - an HTTP/1.0 server, one request at a time, local network only.
//
// The web app adds its console through POST /logyt/push from 127.0.0.1:
// a gold Cobalt does not log JavaScript's console itself.

#include "starboard/webos/arm/ytaf_log_server.h"

#include <arpa/inet.h>
#include <errno.h>
#include <signal.h>
#include <fcntl.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <thread>
#include <vector>

#include "starboard/webos/arm/ytaf_log_server_core.h"

namespace starboard {
namespace webos {
namespace {

using ytaf_log::LineBuffer;
using ytaf_log::Request;
using ytaf_log::Route;

LineBuffer* Buffer() {
  static LineBuffer* buffer = new LineBuffer();
  return buffer;
}

int g_port = 0;

// gettimeofday, lseek and sigprocmask rather than clock_gettime, stat and
// pthread_sigmask: the same code also builds as tools/ytaf-log-preload,
// which must load against the TV's old glibc (the app needs GLIBC_2.12).
std::string Timestamp() {
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  const time_t seconds = tv.tv_sec;
  struct tm tm_local;
  localtime_r(&seconds, &tm_local);
  char out[32];
  std::snprintf(out, sizeof(out), "%02d:%02d:%02d.%03ld ", tm_local.tm_hour,
                tm_local.tm_min, tm_local.tm_sec, static_cast<long>(tv.tv_usec / 1000));
  return out;
}

// Cobalt handles its signals on a thread of its own (suspend_signals.cc);
// ours never take them.
void BlockSignals() {
  sigset_t all;
  sigfillset(&all);
  sigprocmask(SIG_BLOCK, &all, nullptr);
}

// --- Cobalt's log file --------------------------------------------------------
//
// main.cc sends stdout and stderr to /tmp/cobalt-starterless.log (freopen)
// and trims it at 16 MiB to the newest 8 MiB. The page follows that file
// from where it ended when the server started, i.e. from this run.

constexpr char kCobaltLog[] = "/tmp/cobalt-starterless.log";

off_t FileSize(const char* path) {
  const int fd = open(path, O_RDONLY | O_CLOEXEC);
  if (fd < 0) return 0;
  const off_t size = lseek(fd, 0, SEEK_END);
  close(fd);
  return size < 0 ? 0 : size;
}

// Follows `path` from byte `pos` (its size before this run wrote to it).
void FollowFile(const char* path, off_t pos) {
  BlockSignals();
  std::string pending;
  char chunk[8192];
  for (;;) {
    const int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) {
      usleep(500 * 1000);
      continue;
    }
    const off_t size = lseek(fd, 0, SEEK_END);
    if (size >= 0) {
      if (size < pos) pos = size;  // trimmed: carry on from the end
      while (pos < size) {
        const ssize_t n = pread(fd, chunk, sizeof(chunk), pos);
        if (n <= 0) break;
        pos += n;
        pending.append(chunk, static_cast<size_t>(n));
        size_t nl;
        while ((nl = pending.find('\n')) != std::string::npos) {
          if (nl > 0) Buffer()->Add(Timestamp() + pending.substr(0, nl));
          pending.erase(0, nl + 1);
        }
        if (pending.size() > ytaf_log::kMaxLineLength) {
          Buffer()->Add(Timestamp() + pending);
          pending.clear();
        }
      }
    }
    close(fd);
    usleep(500 * 1000);
  }
}

// --- HTTP --------------------------------------------------------------------

std::vector<std::string> LocalAddresses() {
  std::vector<std::string> out;
  struct ifaddrs* list = nullptr;
  if (getifaddrs(&list) != 0) return out;
  for (struct ifaddrs* it = list; it; it = it->ifa_next) {
    if (!it->ifa_addr || it->ifa_addr->sa_family != AF_INET) continue;
    if (it->ifa_flags & IFF_LOOPBACK) continue;
    const uint32_t ip =
        ntohl(reinterpret_cast<struct sockaddr_in*>(it->ifa_addr)->sin_addr.s_addr);
    if (!ytaf_log::IsLocalNetwork(ip)) continue;
    char text[INET_ADDRSTRLEN];
    struct in_addr addr;
    addr.s_addr = htonl(ip);
    if (inet_ntop(AF_INET, &addr, text, sizeof(text))) out.push_back(text);
  }
  freeifaddrs(list);
  return out;
}

void SendAll(int fd, const std::string& data) {
  size_t off = 0;
  while (off < data.size()) {
    const ssize_t n = send(fd, data.data() + off, data.size() - off, MSG_NOSIGNAL);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return;
    off += static_cast<size_t>(n);
  }
}

void Respond(int fd, int status, const char* reason, const char* type,
             const std::string& body, const std::string& extra_headers = "") {
  char head[512];
  std::snprintf(head, sizeof(head),
                "HTTP/1.0 %d %s\r\n"
                "Content-Type: %s\r\n"
                "Content-Length: %zu\r\n"
                "Cache-Control: no-store\r\n"
                "Access-Control-Allow-Origin: *\r\n"
                "Connection: close\r\n",
                status, reason, type, body.size());
  SendAll(fd, std::string(head) + extra_headers + "\r\n" + body);
}

const char kPage[] = R"HTML(<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>YouTube webOS Cobalt AdFree — log</title>
<style>
body{margin:0;background:#0b0d10;color:#d7dce2;font:13px/1.45 ui-monospace,Menlo,Consolas,monospace}
header{position:sticky;top:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 12px;background:#14181d;border-bottom:1px solid #262c33}
header b{color:#fff;font:600 14px system-ui,sans-serif;margin-right:8px}
button,input{background:#1d232a;color:#d7dce2;border:1px solid #333b44;border-radius:6px;padding:4px 10px;font:inherit}
input{min-width:180px}#st{color:#7d8792;margin-left:auto}
pre{margin:0;padding:8px 12px;white-space:pre-wrap;word-break:break-word}
.e{color:#ff7b72}.w{color:#e3b341}.j{color:#79c0ff}.a{color:#7ee787}
</style></head><body>
<header><b>YouTube webOS Cobalt AdFree — log</b>
<button id="p">Pause</button><button id="c">Clear view</button>
<a href="/logyt.txt" download="ytaf-log.txt"><button>Download</button></a>
<input id="f" placeholder="Filter (text)"><span id="st">…</span></header>
<pre id="o"></pre>
<script>
var since=0,paused=false,lines=[],o=document.getElementById('o'),st=document.getElementById('st'),f=document.getElementById('f');
function cls(l){return /error|\[console\.error|\bE\b|uncaught/i.test(l)?'e':/warn/i.test(l)?'w':/\[ytaf appearance\]/.test(l)?'a':/\[js\]/.test(l)?'j':''}
function esc(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;')}
function draw(){var q=f.value.toLowerCase(),h='';for(var i=0;i<lines.length;i++){var l=lines[i];if(q&&l.toLowerCase().indexOf(q)<0)continue;var c=cls(l);h+=c?'<span class="'+c+'">'+esc(l)+'</span>\n':esc(l)+'\n'}
var atEnd=window.innerHeight+window.scrollY>=document.body.scrollHeight-40;o.innerHTML=h;if(atEnd)window.scrollTo(0,document.body.scrollHeight)}
function poll(){if(paused){setTimeout(poll,1000);return}
fetch('/logyt.txt?since='+since,{cache:'no-store'}).then(function(r){var n=r.headers.get('X-Next');if(n)since=+n;return r.text()}).then(function(t){
if(t){var add=t.split('\n');if(add[add.length-1]==='')add.pop();lines=lines.concat(add);if(lines.length>8000)lines=lines.slice(-8000);draw()}
st.textContent=lines.length+' lines · live';setTimeout(poll,1500)}).catch(function(){st.textContent='TV not reachable, retrying…';setTimeout(poll,3000)})}
document.getElementById('p').onclick=function(){paused=!paused;this.textContent=paused?'Resume':'Pause'};
document.getElementById('c').onclick=function(){lines=[];draw()};f.oninput=draw;poll();
</script></body></html>)HTML";

void Handle(int fd, uint32_t peer) {
  struct timeval timeout = {2, 0};
  setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
  setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout));

  if (!ytaf_log::IsLocalNetwork(peer)) {
    Respond(fd, 403, "Forbidden", "text/plain", "local network only\n");
    return;
  }

  std::string data;
  Request request;
  char chunk[4096];
  for (;;) {
    request = ytaf_log::ParseRequest(data);
    if (request.complete_headers &&
        data.size() >= request.header_bytes + request.content_length) {
      break;
    }
    if (data.size() > ytaf_log::kMaxRequestBytes) {
      Respond(fd, 413, "Payload Too Large", "text/plain", "too large\n");
      return;
    }
    const ssize_t n = recv(fd, chunk, sizeof(chunk), 0);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return;
    data.append(chunk, static_cast<size_t>(n));
  }

  switch (ytaf_log::Classify(request, ytaf_log::IsLoopback(peer))) {
    case Route::kPage:
      Respond(fd, 200, "OK", "text/html; charset=utf-8", kPage);
      return;
    case Route::kText: {
      uint64_t next = 0;
      const std::string body =
          Buffer()->Since(ytaf_log::QuerySince(request.query), &next);
      Respond(fd, 200, "OK", "text/plain; charset=utf-8", body,
              "X-Next: " + std::to_string(next) + "\r\n" +
                  "Access-Control-Expose-Headers: X-Next\r\n");
      return;
    }
    case Route::kInfo: {
      std::string urls;
      for (const std::string& ip : LocalAddresses()) {
        if (!urls.empty()) urls += ",";
        urls += "\"http://" + ip + ":" + std::to_string(g_port) + "/logyt\"";
      }
      Respond(fd, 200, "OK", "application/json",
              "{\"port\":" + std::to_string(g_port) + ",\"urls\":[" + urls + "]}");
      return;
    }
    case Route::kPush:
      Buffer()->AddText(Timestamp() + "[js] ",
                        data.substr(request.header_bytes, request.content_length));
      Respond(fd, 204, "No Content", "text/plain", "");
      return;
    case Route::kForbidden:
      Respond(fd, 403, "Forbidden", "text/plain", "push from the TV only\n");
      return;
    case Route::kMethodNotAllowed:
      Respond(fd, 405, "Method Not Allowed", "text/plain", "GET only\n");
      return;
    case Route::kOtherApp:
      Respond(fd, 404, "Not Found", "text/plain; charset=utf-8",
              "This is YouTube webOS Cobalt AdFree's log: /logyt on this port.\n"
              "Nuvio's log is on its own port: 8099, or the address in Nuvio's settings\n"
              "(Settings > About & help > Log) when 8099 was taken.\n");
      return;
    case Route::kNotFound:
      Respond(fd, 404, "Not Found", "text/plain", "try /logyt\n");
      return;
  }
}

int Listen() {
  for (int i = 0; i < ytaf_log::kPortCount; ++i) {
    const int port = ytaf_log::kFirstPort + i;
    // SOCK_CLOEXEC rather than fcntl (fcntl@GLIBC_2.28, see Timestamp()).
    const int fd = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (fd < 0) return -1;
    const int one = 1;
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    struct sockaddr_in addr;
    std::memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_ANY);
    addr.sin_port = htons(static_cast<uint16_t>(port));
    if (bind(fd, reinterpret_cast<struct sockaddr*>(&addr), sizeof(addr)) == 0 &&
        listen(fd, 8) == 0) {
      g_port = port;
      return fd;
    }
    close(fd);
  }
  return -1;
}

void Serve(int listen_fd) {
  BlockSignals();
  for (;;) {
    struct sockaddr_in peer;
    socklen_t length = sizeof(peer);
    const int fd = accept(listen_fd, reinterpret_cast<struct sockaddr*>(&peer), &length);
    if (fd < 0) {
      if (errno == EINTR || errno == ECONNABORTED) continue;
      usleep(200 * 1000);
      continue;
    }
    Handle(fd, ntohl(peer.sin_addr.s_addr));
    close(fd);
  }
}

}  // namespace

long long YtafLogFileSizeNow() { return static_cast<long long>(FileSize(kCobaltLog)); }

bool RunYtafLogDaemon(long long log_start) {
  const int listen_fd = Listen();
  if (listen_fd < 0) return false;
  Buffer()->Add(Timestamp() + "[YTAF] log server (launcher): port " + std::to_string(g_port));
  for (const std::string& ip : LocalAddresses()) {
    Buffer()->Add(Timestamp() + "[YTAF] log server: http://" + ip + ":" + std::to_string(g_port) +
                  "/logyt");
  }
  std::thread(FollowFile, kCobaltLog,
              log_start >= 0 ? static_cast<off_t>(log_start) : FileSize(kCobaltLog))
      .detach();
  Serve(listen_fd);
  return true;
}

void StartYtafLogServer() {
  static bool started = false;
  if (started) return;
  started = true;
  const char* env = std::getenv("YTAF_NETLOG");
  if (env && std::strcmp(env, "0") == 0) return;
  const off_t log_start = FileSize(kCobaltLog);  // before main.cc's freopen
  const int listen_fd = Listen();
  if (listen_fd < 0) return;
  std::thread(FollowFile, kCobaltLog, log_start).detach();
  std::thread(Serve, listen_fd).detach();
  std::fprintf(stderr, "[YTAF] log server: port %d\n", g_port);
  for (const std::string& ip : LocalAddresses()) {
    std::fprintf(stderr, "[YTAF] log server: http://%s:%d/logyt\n", ip.c_str(), g_port);
  }
}

}  // namespace webos
}  // namespace starboard
