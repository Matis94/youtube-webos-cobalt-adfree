// Tests for the local-network log page's logic (ytaf_log_server_core.h).
#include <cassert>
#include <iostream>
#include <string>

#include "ytaf_log_server_core.h"

namespace ytaf_log = starboard::webos::ytaf_log;

namespace {

uint32_t Ip(int a, int b, int c, int d) {
  return (static_cast<uint32_t>(a) << 24) | (static_cast<uint32_t>(b) << 16) |
         (static_cast<uint32_t>(c) << 8) | static_cast<uint32_t>(d);
}

std::string Clean(std::string s) {
  ytaf_log::CleanLine(&s);
  return s;
}

const std::string kEllipsis = "\xE2\x80\xA6";

void TestLocalNetwork() {
  assert(ytaf_log::IsLocalNetwork(Ip(127, 0, 0, 1)));
  assert(ytaf_log::IsLocalNetwork(Ip(192, 168, 0, 167)));
  assert(ytaf_log::IsLocalNetwork(Ip(10, 1, 2, 3)));
  assert(ytaf_log::IsLocalNetwork(Ip(172, 16, 0, 1)));
  assert(ytaf_log::IsLocalNetwork(Ip(172, 31, 255, 255)));
  assert(ytaf_log::IsLocalNetwork(Ip(169, 254, 1, 1)));
  assert(!ytaf_log::IsLocalNetwork(Ip(172, 32, 0, 1)));
  assert(!ytaf_log::IsLocalNetwork(Ip(8, 8, 8, 8)));
  assert(!ytaf_log::IsLocalNetwork(Ip(192, 169, 0, 1)));
  assert(ytaf_log::IsLoopback(Ip(127, 0, 0, 1)));
  assert(!ytaf_log::IsLoopback(Ip(192, 168, 0, 1)));
}

void TestClean() {
  assert(Clean("GET https://x.com/a?key=AIzaSyABC&v=1") ==
         "GET https://x.com/a?key=" + kEllipsis + "&v=1");
  assert(Clean("Authorization: Bearer abc.def") == "Authorization: " + kEllipsis);
  assert(Clean("token=\"s3cr3t\" ok") == "token=\"" + kEllipsis + "\" ok");
  assert(Clean("{\"access_token\":\"zzz\"}").find("zzz") == std::string::npos);
  assert(Clean("psig=1792.abc:def done").find("1792") == std::string::npos);
  const std::string long_id(60, 'a');
  assert(Clean("id " + long_id + " end") == "id aaaaaaaa" + kEllipsis + " end");
  // Ordinary text is left alone.
  assert(Clean("[ytaf appearance] logo=hidden n=1 vis=visible") ==
         "[ytaf appearance] logo=hidden n=1 vis=visible");
  assert(Clean("monkey=1 keyboard: up") == "monkey=1 keyboard: up");
}

void TestBuffer() {
  ytaf_log::LineBuffer buffer;
  buffer.Add("first\n");
  buffer.AddText("[js] ", "a\nb\n\nc");
  uint64_t next = 0;
  assert(buffer.Since(0, &next) == "first\n[js] a\n[js] b\n[js] c\n");
  assert(next == 4);
  assert(buffer.Since(2, &next) == "[js] b\n[js] c\n");
  assert(buffer.Since(4, &next).empty());
  for (size_t i = 0; i < ytaf_log::kMaxLines + 10; ++i) buffer.Add("x");
  const std::string all = buffer.Since(0, &next);
  size_t count = 0;
  for (char c : all) count += c == '\n';
  assert(count == ytaf_log::kMaxLines);
  ytaf_log::LineBuffer longest;
  longest.Add(std::string(ytaf_log::kMaxLineLength * 2, ' ') + "z");
  assert(longest.Since(0, &next).size() <= ytaf_log::kMaxLineLength + 1);
}

void TestRequests() {
  std::string partial = "GET /logyt.txt?since=42 HTTP/1.1\r\nHost: tv\r\n";
  assert(!ytaf_log::ParseRequest(partial).complete_headers);
  const ytaf_log::Request get = ytaf_log::ParseRequest(partial + "\r\n");
  assert(get.complete_headers);
  assert(get.method == "GET" && get.path == "/logyt.txt" && get.query == "since=42");
  assert(ytaf_log::QuerySince(get.query) == 42);
  assert(ytaf_log::QuerySince("a=1&since=7") == 7);
  assert(ytaf_log::QuerySince("") == 0);
  assert(ytaf_log::ParseUnsigned(" 123x") == 123);
  assert(ytaf_log::ParseUnsigned("99999999999999999999999") == UINT64_MAX);
  const ytaf_log::Request huge = ytaf_log::ParseRequest(
      "POST /logyt/push HTTP/1.1\r\nContent-Length: 99999999999\r\n\r\n");
  assert(huge.content_length > ytaf_log::kMaxRequestBytes);

  const std::string body = "line one\nline two";
  const ytaf_log::Request post = ytaf_log::ParseRequest(
      "POST /logyt/push HTTP/1.1\r\nContent-Type: text/plain\r\ncontent-length: " +
      std::to_string(body.size()) + "\r\n\r\n" + body);
  assert(post.content_length == body.size());

  using ytaf_log::Route;
  assert(ytaf_log::Classify(get, false) == Route::kText);
  assert(ytaf_log::Classify(post, true) == Route::kPush);
  assert(ytaf_log::Classify(post, false) == Route::kForbidden);
  ytaf_log::Request page = get;
  page.path = "/logyt";
  assert(ytaf_log::Classify(page, false) == Route::kPage);
  page.method = "DELETE";
  assert(ytaf_log::Classify(page, false) == Route::kMethodNotAllowed);
  page.method = "GET";
  page.path = "/etc/passwd";
  assert(ytaf_log::Classify(page, false) == Route::kNotFound);
  page.path = "/log";
  assert(ytaf_log::Classify(page, false) == Route::kOtherApp);
  // Never Nuvio's port.
  assert(ytaf_log::kFirstPort > 8099 || ytaf_log::kFirstPort + ytaf_log::kPortCount <= 8099);
}

}  // namespace

int main() {
  TestLocalNetwork();
  TestClean();
  TestBuffer();
  TestRequests();
  std::cout << "ytaf log server core: all tests passed\n";
  return 0;
}
