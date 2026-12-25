"""Compare the offline NSIS payload with a verified win-unpacked tree without running setup."""

import argparse
import hashlib
import json
import mmap
import re
import subprocess
import zlib
from collections import Counter
from pathlib import Path


def verify_payload(seven_zip, installer, manifest_path):
    manifest = manifest_path.read_bytes()
    entries = json.loads(manifest)["files"]
    expected = {item["path"]: item["sha256"] for item in entries if not item["path"].endswith(".webm")}
    expected[manifest_path.name] = hashlib.sha256(manifest).hexdigest()
    videos = Counter(item["sha256"] for item in entries if item["path"].endswith(".webm"))
    subprocess.run([seven_zip, "t", "-sccUTF-8", installer], check=True, stdout=subprocess.DEVNULL)
    listing = subprocess.check_output([seven_zip, "l", "-slt", "-sccUTF-8", installer], encoding="utf-8")
    details, records = listing.split("\n----------\n", 1)
    start = int(re.search(r"^Offset = (\d+)", details, re.M)[1])
    length = int(re.search(r"^Physical Size = (\d+)", details, re.M)[1])
    files = []
    for record in records.strip().split("\n\n"):
        fields = dict(line.split(" = ", 1) for line in record.splitlines() if " = " in line)
        if "Path" in fields and not fields["Attributes"].startswith("D"):
            files.append((fields["Path"].replace("\\", "/"), int(fields["Size"])))
    if len(files) != len(expected) or {name for name, _ in files} != set(expected):
        raise ValueError("Installer and update manifest have different file lists")
    # 7za writes archive entries in listing order. No executable or configuration is extracted to disk.
    with subprocess.Popen([seven_zip, "x", "-so", installer], stdout=subprocess.PIPE) as process:
        for name, size in files:
            digest = hashlib.sha256()
            remaining = size
            while remaining:
                data = process.stdout.read(min(remaining, 1024 * 1024))
                if not data:
                    raise ValueError(f"Incomplete installer entry: {name}")
                digest.update(data)
                remaining -= len(data)
            if digest.hexdigest() != expected[name]:
                raise ValueError(f"Incorrect installer digest: {name}")
        if process.stdout.read(1) or process.wait():
            raise ValueError("7za did not return the expected byte stream")
    print(f"PASS: 7za t and SHA-256 of {len(files)} embedded files including app.asar and the update manifest")

    # This electron-builder preset stores WebM data after the 7z block. Compare hash counts, not file order.
    actual = Counter()
    cursor = start + length
    with installer.open("rb") as stream, mmap.mmap(stream.fileno(), 0, access=mmap.ACCESS_READ) as package:
        while cursor + 4 < len(package):
            header = int.from_bytes(package[cursor:cursor + 4], "little")
            cursor += 4
            size = header & 0x7fffffff
            if size > 64 * 1024 * 1024 or cursor + size > len(package):
                raise ValueError("Unexpected NSIS block layout")
            block = package[cursor:cursor + size]
            cursor += size
            if header & 0x80000000:
                decoder = zlib.decompressobj(-15)
                block = decoder.decompress(block, 64 * 1024 * 1024)
                if not decoder.eof:
                    raise ValueError("Incomplete or oversized NSIS block")
            if block.startswith(b"\x1a\x45\xdf\xa3"):
                actual[hashlib.sha256(block).hexdigest()] += 1
    if not videos or actual != videos:
        raise ValueError("Embedded WebM contents differ from the verified update manifest")
    print(f"PASS: SHA-256 of {sum(actual.values())} NSIS WebM payloads matched, including duplicate counts")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", help="Numeric desktop release, for example 2.29.7")
    parser.add_argument("--sevenzip", default="7za.exe", help="Path to electron-builder's 7za.exe")
    args = parser.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", args.version):
        parser.error("Use a numeric release version")
    addons = Path(__file__).resolve().parents[1]
    release = addons.parent / "wow-companion/apps/stage-tamagotchi" / f"dist-portable-{args.version}/win-unpacked"
    verify_payload(args.sevenzip, addons / f"WoWCompanion-{args.version}-windows-x64-setup.exe",
                   release / "wow-companion-update.json")
