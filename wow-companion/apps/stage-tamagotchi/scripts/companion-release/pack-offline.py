"""Wrap the offline NSIS installer and its original adjacent data file in a ZIP64."""
import argparse
import hashlib
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_STORED, ZipFile


def package(source: Path, destination: Path, version: str) -> Path:
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Use a numeric product release version")
    stem = f"wow-companion-{version}"
    inputs = [source / f"{stem}-windows-x64-setup.exe", source / f"{stem}-x64.nsis.7z"]
    for path in inputs:
        if not path.is_file() or path.is_symlink() or path.stat().st_size == 0:
            raise ValueError(f"Missing installer input: {path}")
    destination.mkdir(parents=True, exist_ok=True)
    output = destination / f"WoWCompanion-{version}-windows-x64-offline.zip"
    with NamedTemporaryFile(dir=destination, suffix=".zip.tmp", delete=False) as temp:
        staging = Path(temp.name)
    try:
        with ZipFile(staging, "w", compression=ZIP_STORED, allowZip64=True) as archive:
            for path in inputs:
                archive.write(path, path.name)
        with ZipFile(staging) as archive:
            if archive.testzip() is not None:
                raise OSError("ZIP integrity check failed")
        with staging.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        staging.replace(output)
        output.with_suffix(".zip.sha256").write_text(f"{digest}  {output.name}\n", encoding="ascii")
        return output
    finally:
        staging.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="electron-builder nsis-web output directory")
    parser.add_argument("destination", type=Path, help="Directory to receive the ZIP and SHA-256")
    parser.add_argument("version", help="Product release version")
    args = parser.parse_args()
    print(package(args.source, args.destination, args.version))
