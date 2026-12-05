#!/usr/bin/env python3
"""Rebuild a release IPK with this branch's web app, keeping everything else.

  repack-release-ipk.py BASE.ipk WEBAPP_OUTPUT_DIR OUT.ipk [ASSETS_DIR [LAUNCHER]]

Replaces adblockMain.js/.css and adblockPreload.js; with ASSETS_DIR also
icon.png/largeIcon.png and appinfo's title/iconColor; with LAUNCHER (output of
scripts/build-ytaf-launcher.sh) adds it next to cobalt and makes it "main",
for the local-network log page on a runtime built without it. Member order,
modes and owners (0/5000) are kept; Installed-Size moves by the size change.
Check the result with scripts/verify-ipk-container.py.
"""
import gzip, io, sys, tarfile, time
from pathlib import Path

src, webdir, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
PREFIX = 'usr/palm/applications/youtube.leanback.v4/content/web/adblock/'
REPLACE = {PREFIX + n: (webdir / n).read_bytes() for n in ('adblockMain.js', 'adblockMain.css', 'adblockPreload.js')}
APP = 'usr/palm/applications/youtube.leanback.v4/'
LAUNCHER = Path(sys.argv[5]).read_bytes() if len(sys.argv) > 5 else None
# Optional 4th argument: the repo's assets dir (icons), plus appinfo tweaks.
if len(sys.argv) > 4:
    assets = Path(sys.argv[4])
    for n in ('icon.png', 'largeIcon.png'):
        REPLACE[APP + n] = (assets / n).read_bytes()
    import json
    REPLACE[APP + 'appinfo.json'] = None  # filled from the original below
now = int(time.time())

data = src.read_bytes()
assert data.startswith(b'!<arch>\n')
members, pos = [], 8
while pos < len(data):
    hdr = data[pos:pos + 60]
    name = hdr[:16].decode().strip().rstrip('/')
    size = int(hdr[48:58].decode().strip())
    members.append((name, hdr, data[pos + 60:pos + 60 + size]))
    pos += 60 + size + (size % 2)
print('members', [(m[0], m[1][16:48].decode()) for m in members])

def rewrite_tar(blob, edit):
    tin = tarfile.open(fileobj=io.BytesIO(blob), mode='r:gz')
    buf = io.BytesIO()
    gz = gzip.GzipFile(fileobj=buf, mode='wb', mtime=now, compresslevel=9)
    tout = tarfile.open(fileobj=gz, mode='w', format=tin.format)
    for m in tin.getmembers():
        payload = tin.extractfile(m).read() if m.isfile() else None
        m, payload = edit(m, payload)
        tout.addfile(m, io.BytesIO(payload) if payload is not None else None)
        # The launcher goes right after the cobalt binary, with its metadata.
        if LAUNCHER is not None and m.name.lstrip('./') == APP + 'cobalt':
            import copy
            n = copy.copy(m)
            n.name = m.name[: -len('cobalt')] + 'ytaf-launcher'
            n.size = len(LAUNCHER)
            n.mtime = now
            delta[0] += len(LAUNCHER)
            tout.addfile(n, io.BytesIO(LAUNCHER))
    tout.close(); gz.close()
    return buf.getvalue()

replaced, delta = set(), [0]
def edit_data(m, payload):
    key = m.name.lstrip('./')
    if key == APP + 'appinfo.json' and key in REPLACE:
        info = json.loads(payload)
        info['title'] = 'YouTube'
        info['iconColor'] = '#FFFFFF'
        if LAUNCHER is not None:
            info['main'] = 'ytaf-launcher'
        REPLACE[key] = (json.dumps(info, indent=2, ensure_ascii=False) + '\n').encode()
    if key in REPLACE:
        delta[0] += len(REPLACE[key]) - m.size
        payload = REPLACE[key]; m.size = len(payload); m.mtime = now; replaced.add(key)
    return m, payload

blobs = {n: b for n, _, b in members}
new_data = rewrite_tar(blobs['data.tar.gz'], edit_data)
assert replaced == set(REPLACE), replaced
def edit_control(m, payload):
    if m.name.lstrip('./') == 'control':
        # ares-package's own figure, moved by the change in file sizes.
        lines = [f"Installed-Size: {int(l.split(':')[1]) + delta[0]}" if l.startswith('Installed-Size:') else l
                 for l in payload.decode().split('\n')]
        payload = '\n'.join(lines).encode(); m.size = len(payload); m.mtime = now
    return m, payload
new_control = rewrite_tar(blobs['control.tar.gz'], edit_control)

outb = bytearray(b'!<arch>\n')
for name, hdr, blob in members:
    blob = {'data.tar.gz': new_data, 'control.tar.gz': new_control}.get(name, blob)
    h = bytearray(hdr)
    h[16:28] = str(now).ljust(12).encode()
    h[48:58] = str(len(blob)).ljust(10).encode()
    outb += h + blob + (b'\n' if len(blob) % 2 else b'')
out.write_bytes(outb)
print('wrote', out, len(outb), 'size delta', delta[0])
