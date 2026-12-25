"""Inspect the actual IPA and its load commands without requiring Xcode."""
import hashlib
import json
import os
from pathlib import Path
import plistlib
import stat
import struct
import sys
import zipfile

ipa = Path(sys.argv[1])
dist = Path(os.getenv("STAGE_DIST", "dist"))
base = "Payload/StageLyrics.app/"
with zipfile.ZipFile(ipa) as archive:
    assert archive.testzip() is None, "Corrupted IPA"
    files = archive.namelist()
    assert all(f.startswith(base) and ".." not in f for f in files)
    assert not any("_CodeSignature" in f or f.endswith((".mobileprovision", ".p12", ".pem")) for f in files)
    info = plistlib.loads(archive.read(base + "Info.plist"))
    assert info["CFBundlePackageType"] == "APPL"
    assert info["CFBundleSupportedPlatforms"] == ["iPhoneOS"]
    assert info["UIDeviceFamily"] == [1, 2]
    name = base + info["CFBundleExecutable"]
    assert archive.getinfo(name).external_attr >> 16 & stat.S_IXUSR
    image = archive.read(name)
    magic, arch, _, kind, n, _, _, _ = struct.unpack_from("<8I", image)
    assert (magic, arch, kind) == (0xfeedfacf, 0x0100000c, 2), "Not an ARM64 Mach-O executable"
    platform = None
    offset = 32
    for _ in range(n):
        command, size = struct.unpack_from("<II", image, offset)
        assert size >= 8 and offset + size <= len(image)
        assert command != 0x1d, "LC_CODE_SIGNATURE must be absent"
        if command == 0x32:
            platform, minimum = struct.unpack_from("<II", image, offset + 8)
        offset += size
    assert platform == 2, "Expected a physical iOS device binary"
    assert minimum == (16 << 16) + (5 << 8)
    for part in (b"StageController", b"StageWriter", b"StageFiles", b"WebKit.framework", b"AVFoundation.framework"):
        assert part in image
    for filename in ("index.html", "NOTICE.txt"):
        assert archive.read(base + filename) == (dist / filename).read_bytes()
    for filename, side in (("Icon60@2x",120),("Icon60@3x",180),("Icon76@2x",152),("Icon83.5@2x",167)):
        icon = archive.read(base + filename + ".png")
        assert struct.unpack_from(">II",icon,16) == (side, side)
    catalog = Path(os.getenv("STAGE_CATALOG", "src")) / "catalog.json"
    html = archive.read(base + "index.html")
    assert all(song["title"].encode() in html for song in json.loads(catalog.read_text(encoding="utf-8")))
print("Validated unsigned iOS device app · ARM64 · iOS 16.5+")
print(hashlib.sha256(ipa.read_bytes()).hexdigest(), ipa.name, sep="  ")
