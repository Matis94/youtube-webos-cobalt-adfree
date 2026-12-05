#!/usr/bin/env python3
"""Rebuild a release IPK with this branch's web app, keeping everything else.

  repack-release-ipk.py BASE.ipk OUT.ipk --webapp webapp/output
      [--assets assets] [--preload-lib output/libytaflog.so]

--webapp       replaces adblockMain.js/.css and adblockPreload.js
--assets       replaces icon.png/largeIcon.png and sets appinfo's title and
               iconColor
--appinfo K=V  sets an appinfo.json key (repeatable; JSON values allowed),
               e.g. --appinfo resolution=1920x1080
--preload-lib  adds the library to the app's lib/ and to cobalt's DT_NEEDED
               (patchelf), for the local-network log page on a runtime built
               without it (scripts/build-ytaf-log-preload.sh, docs/network-log.md)

Member order, modes and owners (0/5000) are kept; Installed-Size moves by the
size change. Check the result with scripts/verify-ipk-container.py.
"""
import argparse
import copy
import gzip
import io
import json
import subprocess
import tarfile
import tempfile
import time
from pathlib import Path

APP = 'usr/palm/applications/youtube.leanback.v4/'
WEB = APP + 'content/web/adblock/'

parser = argparse.ArgumentParser()
parser.add_argument('base', type=Path)
parser.add_argument('out', type=Path)
parser.add_argument('--webapp', type=Path, required=True)
parser.add_argument('--assets', type=Path)
parser.add_argument('--preload-lib', type=Path)
parser.add_argument('--appinfo', action='append', default=[])
args = parser.parse_args()

now = int(time.time())
replace = {WEB + n: (args.webapp / n).read_bytes()
           for n in ('adblockMain.js', 'adblockMain.css', 'adblockPreload.js')}
if args.assets:
    for n in ('icon.png', 'largeIcon.png'):
        replace[APP + n] = (args.assets / n).read_bytes()
preload = args.preload_lib.read_bytes() if args.preload_lib else None

data = args.base.read_bytes()
assert data.startswith(b'!<arch>\n'), 'not an ar archive'
members, pos = [], 8
while pos < len(data):
    hdr = data[pos:pos + 60]
    name = hdr[:16].decode().strip().rstrip('/')
    size = int(hdr[48:58].decode().strip())
    members.append((name, hdr, data[pos + 60:pos + 60 + size]))
    pos += 60 + size + (size % 2)
blobs = {n: b for n, _, b in members}


def patch_cobalt(binary):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'cobalt'
        path.write_bytes(binary)
        subprocess.run(['patchelf', '--add-needed', 'libytaflog.so', str(path)], check=True)
        return path.read_bytes()


def rewrite_tar(blob, edit, after=None):
    tin = tarfile.open(fileobj=io.BytesIO(blob), mode='r:gz')
    buf = io.BytesIO()
    gz = gzip.GzipFile(fileobj=buf, mode='wb', mtime=now, compresslevel=9)
    tout = tarfile.open(fileobj=gz, mode='w', format=tin.format)
    for m in tin.getmembers():
        payload = tin.extractfile(m).read() if m.isfile() else None
        m, payload = edit(m, payload)
        tout.addfile(m, io.BytesIO(payload) if payload is not None else None)
        if after:
            for extra, extra_payload in after(m):
                tout.addfile(extra, io.BytesIO(extra_payload))
    tout.close()
    gz.close()
    return buf.getvalue()


replaced, delta = set(), [0]


def edit_data(m, payload):
    key = m.name.lstrip('./')
    if key == APP + 'appinfo.json' and (args.assets or args.appinfo):
        info = json.loads(payload)
        if args.assets:
            info['title'] = 'YouTube'
            info['iconColor'] = '#FFFFFF'
        for item in args.appinfo:
            k, _, v = item.partition('=')
            try:
                info[k] = json.loads(v)
            except ValueError:
                info[k] = v
        replace[key] = (json.dumps(info, indent=2, ensure_ascii=False) + '\n').encode()
    if key == APP + 'cobalt' and preload is not None:
        replace[key] = patch_cobalt(payload)
    if key in replace:
        delta[0] += len(replace[key]) - m.size
        payload = replace[key]
        m.size = len(payload)
        m.mtime = now
        replaced.add(key)
    return m, payload


def add_after(m):
    # libytaflog.so goes after the app's libstdc++, with its metadata.
    key = m.name.lstrip('./')
    if preload is not None and key == APP + 'lib/libstdc++.so.6':
        n = copy.copy(m)
        n.name = m.name[: -len('libstdc++.so.6')] + 'libytaflog.so'
        n.size = len(preload)
        n.mtime = now
        delta[0] += len(preload)
        replaced.add(APP + 'lib/libytaflog.so')
        yield n, preload


new_data = rewrite_tar(blobs['data.tar.gz'], edit_data, add_after)
missing = set(replace) - replaced
if preload is not None and APP + 'lib/libytaflog.so' not in replaced:
    missing.add(APP + 'lib/libstdc++.so.6 (to place libytaflog.so after)')
assert not missing, f'not found in the IPK: {sorted(missing)}'


def edit_control(m, payload):
    if m.name.lstrip('./') == 'control':
        lines = [f"Installed-Size: {int(l.split(':')[1]) + delta[0]}"
                 if l.startswith('Installed-Size:') else l
                 for l in payload.decode().split('\n')]
        payload = '\n'.join(lines).encode()
        m.size = len(payload)
        m.mtime = now
    return m, payload


new_control = rewrite_tar(blobs['control.tar.gz'], edit_control)

out = bytearray(b'!<arch>\n')
for name, hdr, blob in members:
    blob = {'data.tar.gz': new_data, 'control.tar.gz': new_control}.get(name, blob)
    h = bytearray(hdr)
    h[16:28] = str(now).ljust(12).encode()
    h[48:58] = str(len(blob)).ljust(10).encode()
    out += h + blob + (b'\n' if len(blob) % 2 else b'')
args.out.write_bytes(out)
print('wrote', args.out, len(out), 'bytes; size delta', delta[0])
