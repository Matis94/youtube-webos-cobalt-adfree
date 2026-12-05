#!/usr/bin/env bash
# Builds tools/ytaf-log-preload as output/libytaflog.so for the TV: ARMv7,
# soft-float ABI like the runtime, linked to the app's own libstdc++, and
# checked to need no glibc symbol newer than the runtime does (GLIBC_2.12).
# Needs g++-arm-linux-gnueabi.
set -euo pipefail
repo_root="$(cd "$(dirname "$0")/.." && pwd)"
inc="$(mktemp -d)"
trap 'rm -rf "$inc"' EXIT
mkdir -p "$inc/starboard/webos" "$repo_root/output"
ln -s "$repo_root/cobalt-platform/webos/arm" "$inc/starboard/webos/arm"
out="$repo_root/output/libytaflog.so"
"${CXX:-arm-linux-gnueabi-g++}" -std=c++14 -Wall -Wextra -Werror -O2 -fPIC -shared \
  -march=armv7-a -mfpu=vfpv3-d16 -mfloat-abi=softfp \
  -fno-stack-protector -U_FORTIFY_SOURCE -D_FORTIFY_SOURCE=0 \
  -U_TIME_BITS -U_FILE_OFFSET_BITS -D_TIME_BITS=32 -D_FILE_OFFSET_BITS=32 \
  -Wl,-soname,libytaflog.so -Wl,--as-needed -s \
  -I "$inc" \
  "$repo_root/tools/ytaf-log-preload/preload.cc" \
  "$repo_root/cobalt-platform/webos/arm/ytaf_log_server.cc" \
  -o "$out"
readelf="${READELF:-arm-linux-gnueabi-readelf}"
newest="$("$readelf" -V "$out" | grep -o 'GLIBC_[0-9.]*' | sort -Vu | tail -1)"
echo "libytaflog.so needs up to $newest"
if [ "$(printf '%s\n%s\n' "$newest" GLIBC_2.12 | sort -V | tail -1)" != GLIBC_2.12 ]; then
  "$readelf" --dyn-syms "$out" | grep -E 'GLIBC_2\.(1[3-9]|[2-9][0-9])' >&2 || true
  echo "error: needs a glibc newer than the runtime's GLIBC_2.12" >&2
  exit 1
fi
