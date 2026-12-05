// Copyright 2026 The YTAF Authors. All Rights Reserved.
//
// Local-network log page (http://<tv-ip>:8100/logyt), modelled on Nuvio's
// logrede.c: the logic that does not touch sockets or threads, kept in a
// header so scripts/test-ytaf-log-server.cc can test it on a desktop.
//
// Rules:
//   - answers only addresses of the local network (10/8, 172.16/12,
//     192.168/16, 169.254/16) and the TV itself (127/8);
//   - GET /logyt (the page), /logyt.txt (the text, ?since=N for new lines
//     only), /logyt/info (the page's address, for the web app's menu);
//     POST /logyt/push from 127.0.0.1 only (the web app's console);
//   - every line is cleaned before it is stored: values of key/token/
//     password/signature parameters and Authorization/Bearer headers become
//     "…", long runs of letters and digits (keys, signed URLs) are cut.

#ifndef STARBOARD_WEBOS_ARM_YTAF_LOG_SERVER_CORE_H_
#define STARBOARD_WEBOS_ARM_YTAF_LOG_SERVER_CORE_H_

#include <cctype>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <mutex>
#include <string>
#include <vector>

namespace starboard {
namespace webos {
namespace ytaf_log {

// 8100..8109, the first free one. Not 8099: that is Nuvio's log page, and
// YouTube stays running in the background, so it would hold Nuvio's port.
constexpr int kFirstPort = 8100;
constexpr int kPortCount = 10;
constexpr size_t kMaxLines = 4000;
constexpr size_t kMaxLineLength = 2000;
constexpr size_t kMaxRequestBytes = 256 * 1024;
constexpr size_t kLongTokenLength = 40;

// An IPv4 address in host byte order is allowed to read the log.
inline bool IsLocalNetwork(uint32_t ip) {
  const uint32_t a = ip >> 24;
  const uint32_t b = (ip >> 16) & 0xff;
  if (a == 127 || a == 10) return true;
  if (a == 172 && b >= 16 && b <= 31) return true;
  if (a == 192 && b == 168) return true;
  if (a == 169 && b == 254) return true;
  return false;
}

inline bool IsLoopback(uint32_t ip) { return (ip >> 24) == 127; }

// Leading decimal digits of `text` (after spaces), saturating; 0 if none.
// Not strtoul: newer glibc headers turn that into __isoc23_strtoul, which the
// TV's glibc does not have (tools/ytaf-log-preload).
inline uint64_t ParseUnsigned(const char* text) {
  while (*text == ' ' || *text == '\t') ++text;
  uint64_t value = 0;
  for (; *text >= '0' && *text <= '9'; ++text) {
    const uint64_t digit = static_cast<uint64_t>(*text - '0');
    if (value > (UINT64_MAX - digit) / 10) return UINT64_MAX;
    value = value * 10 + digit;
  }
  return value;
}

inline bool IsKeyChar(char c) {
  return std::isalnum(static_cast<unsigned char>(c)) || c == '_' || c == '-';
}

inline std::string Lower(const std::string& s) {
  std::string out(s);
  for (char& c : out) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return out;
}

// Parameter and header names whose values never leave the TV.
inline bool IsSecretName(const std::string& lower_name) {
  static const char* const kSecrets[] = {
      "key",          "apikey",    "api_key",  "token",     "access_token",
      "refresh_token", "id_token", "auth",     "authorization", "password",
      "passwd",       "secret",    "sig",      "signature", "psig",
      "cookie",       "set-cookie", "sid",     "client_secret"};
  for (const char* secret : kSecrets) {
    if (lower_name == secret) return true;
  }
  return false;
}

// Cleans one line in place: "name=value" and "name: value" pairs with a
// secret name, "Bearer value", and runs of kLongTokenLength or more key
// characters. A replaced value of one or two bytes grows by the "…".
inline void CleanLine(std::string* line) {
  std::string& s = *line;
  std::string out;
  out.reserve(s.size());
  size_t i = 0;
  while (i < s.size()) {
    if (IsKeyChar(s[i])) {
      size_t j = i;
      while (j < s.size() && IsKeyChar(s[j])) ++j;
      const std::string word = s.substr(i, j - i);
      const std::string lower = Lower(word);
      // "name=value", "name: value", "name:value" or "Bearer value".
      size_t k = j;
      bool pair = false;
      // JSON: "name":"value" has the name's closing quote first.
      if (k + 1 < s.size() && s[k] == '"' && s[k + 1] == ':') ++k;
      if (k < s.size() && s[k] == '=') {
        ++k;
        pair = true;
      } else if (k < s.size() && s[k] == ':') {
        ++k;
        while (k < s.size() && s[k] == ' ') ++k;
        pair = true;
      } else if (lower == "bearer" && k < s.size() && s[k] == ' ') {
        ++k;
        pair = true;
      }
      if (pair && (IsSecretName(lower) || lower == "bearer")) {
        // Header values (Authorization: Bearer x, Cookie: a=b; c=d) run to
        // the end of the line.
        if (lower == "authorization" || lower == "cookie" || lower == "set-cookie") {
          out.append(s, i, k - i);
          if (k < s.size()) out.append("\xE2\x80\xA6");
          i = s.size();
          continue;
        }
        // A quoted value keeps its opening quote: token="…".
        if (k < s.size() && s[k] == '"') ++k;
        size_t end = k;
        while (end < s.size() && s[end] != '&' && s[end] != ' ' && s[end] != '"' &&
               s[end] != ',' && s[end] != ';' && s[end] != '}' && s[end] != '\'') {
          ++end;
        }
        out.append(s, i, k - i);
        if (end > k) out.append("\xE2\x80\xA6");  // "…"
        i = end;
        continue;
      }
      if (word.size() >= kLongTokenLength) {
        out.append(word, 0, 8);
        out.append("\xE2\x80\xA6");
      } else {
        out.append(word);
      }
      i = j;
      continue;
    }
    out.push_back(s[i]);
    ++i;
  }
  s.swap(out);
}

// The last kMaxLines lines, each with a sequence number for ?since=N.
class LineBuffer {
 public:
  void Add(const std::string& raw) {
    std::string line(raw);
    while (!line.empty() && (line.back() == '\n' || line.back() == '\r')) line.pop_back();
    if (line.empty()) return;
    if (line.size() > kMaxLineLength) line.resize(kMaxLineLength);
    CleanLine(&line);
    std::lock_guard<std::mutex> lock(mutex_);
    lines_.push_back(Entry{++last_seq_, line});
    while (lines_.size() > kMaxLines) lines_.pop_front();
  }

  // Splits a chunk (several lines, maybe a partial last one) with a prefix.
  void AddText(const std::string& prefix, const std::string& text) {
    size_t start = 0;
    while (start < text.size()) {
      size_t end = text.find('\n', start);
      if (end == std::string::npos) end = text.size();
      if (end > start) Add(prefix + text.substr(start, end - start));
      start = end + 1;
    }
  }

  // Lines after `since`, as text; *next gets the number to ask for next.
  std::string Since(uint64_t since, uint64_t* next) const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::string out;
    for (const Entry& entry : lines_) {
      if (entry.seq <= since) continue;
      out.append(entry.text);
      out.push_back('\n');
    }
    if (next) *next = last_seq_;
    return out;
  }

  uint64_t last_seq() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return last_seq_;
  }

 private:
  struct Entry {
    uint64_t seq;
    std::string text;
  };
  mutable std::mutex mutex_;
  std::deque<Entry> lines_;
  uint64_t last_seq_ = 0;
};

struct Request {
  std::string method;
  std::string path;   // without the query
  std::string query;  // without '?'
  size_t content_length = 0;
  size_t header_bytes = 0;  // request line + headers + blank line
  bool complete_headers = false;
};

// Parses what has arrived so far. complete_headers stays false until the
// blank line after the headers has been read.
inline Request ParseRequest(const std::string& data) {
  Request r;
  const size_t end = data.find("\r\n\r\n");
  if (end == std::string::npos) return r;
  r.complete_headers = true;
  r.header_bytes = end + 4;
  const size_t line_end = data.find("\r\n");
  const std::string first = data.substr(0, line_end);
  const size_t sp1 = first.find(' ');
  const size_t sp2 = sp1 == std::string::npos ? std::string::npos : first.find(' ', sp1 + 1);
  if (sp1 == std::string::npos || sp2 == std::string::npos) return r;
  r.method = first.substr(0, sp1);
  std::string target = first.substr(sp1 + 1, sp2 - sp1 - 1);
  const size_t q = target.find('?');
  if (q != std::string::npos) {
    r.query = target.substr(q + 1);
    target.resize(q);
  }
  r.path = target;
  size_t pos = line_end + 2;
  while (pos < end) {
    size_t next = data.find("\r\n", pos);
    if (next == std::string::npos || next > end) next = end;
    const std::string header = data.substr(pos, next - pos);
    const size_t colon = header.find(':');
    if (colon != std::string::npos && Lower(header.substr(0, colon)) == "content-length") {
      const uint64_t length = ParseUnsigned(header.c_str() + colon + 1);
      r.content_length = length > kMaxRequestBytes ? kMaxRequestBytes + 1 : static_cast<size_t>(length);
    }
    pos = next + 2;
  }
  return r;
}

// The value of ?since=N, or 0.
inline uint64_t QuerySince(const std::string& query) {
  size_t pos = 0;
  while (pos <= query.size()) {
    size_t amp = query.find('&', pos);
    if (amp == std::string::npos) amp = query.size();
    const std::string part = query.substr(pos, amp - pos);
    if (part.compare(0, 6, "since=") == 0) {
      return ParseUnsigned(part.c_str() + 6);
    }
    pos = amp + 1;
  }
  return 0;
}

enum class Route { kPage, kText, kInfo, kPush, kOtherApp, kNotFound, kMethodNotAllowed, kForbidden };

inline Route Classify(const Request& r, bool from_loopback) {
  if (r.path == "/logyt" || r.path == "/logyt/") {
    return r.method == "GET" ? Route::kPage : Route::kMethodNotAllowed;
  }
  if (r.path == "/logyt.txt") {
    return r.method == "GET" ? Route::kText : Route::kMethodNotAllowed;
  }
  if (r.path == "/logyt/info") {
    return r.method == "GET" ? Route::kInfo : Route::kMethodNotAllowed;
  }
  if (r.path == "/logyt/push") {
    if (r.method != "POST") return Route::kMethodNotAllowed;
    return from_loopback ? Route::kPush : Route::kForbidden;
  }
  // Nuvio's page (/log, /log.txt): another app's log, on its own port.
  if (r.path == "/log" || r.path == "/log.txt") return Route::kOtherApp;
  return Route::kNotFound;
}

}  // namespace ytaf_log
}  // namespace webos
}  // namespace starboard

#endif  // STARBOARD_WEBOS_ARM_YTAF_LOG_SERVER_CORE_H_
