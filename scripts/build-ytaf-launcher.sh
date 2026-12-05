#!/usr/bin/env bash
# Builds tools/ytaf-launcher as a static ARMv7 binary (soft-float ABI, like
# the Cobalt runtime: /lib/ld-linux.so.3), so it needs nothing from the TV.
# Needs g++-arm-linux-gnueabi. Output: output/ytaf-launcher
set -euo pipefail
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
inc="$(mktemp -d)"
trap 'rm -rf "$inc"' EXIT
mkdir -p "$inc/starboard/webos" "$repo_root/output"
ln -s "$repo_root/cobalt-platform/webos/arm" "$inc/starboard/webos/arm"
"${CXX:-arm-linux-gnueabi-g++}" -std=c++14 -Wall -Wextra -Werror -O2 -pthread \
  -march=armv7-a -mfpu=vfpv3-d16 -mfloat-abi=softfp -static -s \
  -I "$inc" \
  "$repo_root/tools/ytaf-launcher/launcher.cc" \
  "$repo_root/cobalt-platform/webos/arm/ytaf_log_server.cc" \
  -o "$repo_root/output/ytaf-launcher" 2> >(grep -v -e getifaddrs -e 'statically linked' >&2)
file "$repo_root/output/ytaf-launcher" 2>/dev/null || true
