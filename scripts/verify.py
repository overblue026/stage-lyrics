"""Check packaged clients using only the Python standard library."""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from zipfile import ZipFile

parser = argparse.ArgumentParser()
parser.add_argument("--dist", default="dist", type=Path)
parser.add_argument("--release", default="release", type=Path)
parser.add_argument("--catalog", default="src/catalog.json", type=Path)
args = parser.parse_args()
content = (args.dist / "index.html").read_bytes()
for song in json.loads(args.catalog.read_text(encoding="utf-8")):
    assert song["title"].encode() in content, "missing preset"
folder = "Stage Lyrics/"
app = folder + "resources/app/"
windows = args.release / "Stage-Lyrics-Windows-x64.zip"
android = args.release / "Stage-Lyrics-Android.apk"
for path in (windows, android):
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        assert not any(name.endswith((".jks", ".keystore", ".p12", ".wav", ".mp3", ".m4a"))
                       for name in archive.namelist())
        if path == windows:
            assert archive.read(app + "dist/index.html") == content
            assert json.loads(archive.read(app + "package.json"))["main"] == "desktop/main.cjs"
            for f in Path("desktop").glob("*.cjs"):
                assert archive.read(app + f.as_posix()) == f.read_bytes()
            assert folder + "resources/default_app.asar" not in archive.namelist()
            with archive.open(folder + "Stage Lyrics.exe") as exe:
                header = exe.read(4096)
                assert header[:2] == b"MZ"
                pe = struct.unpack_from("<I",header,60)[0]
                assert header[pe:pe+6] == b"PE\x00\x00\x64\x86"
            notice = folder + "NOTICE.txt"
        else:
            assert archive.read("assets/index.html") == content
            dex = archive.read("classes.dex")
            for cls in ("MainActivity", "Renderer", "Encoder", "Files", "Library"):
                assert ("Lio/github/overblue026/stagelyrics/" + cls + ";").encode() in dex
            notice = "assets/NOTICE.txt"
        assert archive.read(notice) == (args.dist / "NOTICE.txt").read_bytes()
    with path.open("rb") as f:
        print(hashlib.file_digest(f, "sha256").hexdigest(), "", path.name)
