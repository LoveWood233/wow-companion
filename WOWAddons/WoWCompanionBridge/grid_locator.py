"""Find a lost one-pixel grid in one window-scoped WoW client frame."""
from __future__ import annotations

import math
import re

from geometry import CompactStretch, Image, _compact_frame, _levels
from protocol import FrameError, GAME_PROTOCOLS, frame_magic


_BITS = bytes(0 if level <= 96 else 1 if level >= 160 else 2 for level in range(256))
_MAX_PIXELS = 7680 * 4320
_MAX_HITS = 2048
_MAX_CROPS = 12


def _crop(bgra, width, height, x, y):
    """Only the extra row and column used for snapping can extend past the edge."""
    stride = width * 4
    start = y * stride + x * 4
    length = min(65, width - x) * 4
    rows = (bgra[i:i + length].ljust(260, b"\x80")
            for i in range(start, start + min(height - y, 65) * stride, stride))
    return Image(b"".join(rows).ljust(65 * 260, b"\x80"), 65, 65)


def locate_compact(bgra: bytes, width: int, height: int, protocol: str) -> tuple[int, int] | None:
    """Return an unambiguous client offset. A match still needs live heartbeats."""
    if (type(width) is not int or type(height) is not int or min(width, height) < 64
            or width * height > _MAX_PIXELS or len(bgra) != width * height * 4
            or protocol not in GAME_PROTOCOLS.values()):
        return None

    # Use one channel for a cheap hint. The full decoder checks all three.
    bits = bgra[::4].translate(_BITS)
    magic = bytes((byte >> bit) & 1 for byte in frame_magic(protocol) for bit in range(7, -1, -1))
    expanded = {magic[:i] + magic[i - 1:] for i in range(1, 32)}
    candidates = set()
    hits = 0
    # A duplicated column either preserves the first half of the magic or
    # shifts its intact second half by one pixel. Both searches run in C.
    for needle, shift in ((magic[:16], 0), (magic[16:], 17)):
        pos = bits.rfind(needle, shift)
        while pos >= 0:
            hits += 1
            if hits > _MAX_HITS:
                return None
            offset = pos - shift
            y, x = divmod(offset, width)
            if (x + 64 <= width and y + 64 <= height
                    and (bits.startswith(magic, offset) or bits[offset:offset + 33] in expanded)):
                candidates.add((x, y))
                if len(candidates) > _MAX_CROPS:
                    return None
            pos = bits.rfind(needle, shift, pos + len(needle) - 1)

    valid = []
    for x, y in candidates:
        try:
            _compact_frame(_levels(_crop(bgra, width, height, x, y)), protocol)
        except FrameError:
            continue
        valid.append((x, y))

    if not valid:
        return None
    # Repeating the very first row or column can give the same frame two
    # adjacent starts. Never choose between separate, independently valid grids.
    x, y = max(valid)
    if any(abs(i - x) > 1 or abs(j - y) > 1 for i, j in valid):
        return None
    return x, y


class _WindowCrop:
    def __init__(self, bgra, width):
        self.pixels, self.width = bgra, width

    def grab(self, x, y, width, height):
        stride = self.width * 4
        start = (y * self.width + x) * 4
        return b"".join(self.pixels[i:i + width * 4] for i in range(start, start + height * stride, stride))


def locate_stretched(bgra, width, height, size, protocol):
    """Find grayscale runs, then undo the compositing scale and verify the full packet."""
    if (width * height > _MAX_PIXELS or len(bgra) != width * height * 4
            or not all(64 <= a <= b <= 1.05 * a for a, b in zip(size, (width, height)))):
        return None
    # Interpolation mixes black and white but leaves all three channels equal.
    blue = int.from_bytes(bgra[::4], "little")
    diff = ((blue ^ int.from_bytes(bgra[1::4], "little"))
            | (blue ^ int.from_bytes(bgra[2::4], "little"))).to_bytes(width * height, "little")
    spans = {}
    for match in re.finditer(b"\x00{61,}", diff):
        y, x = divmod(match.start(), width)
        if match.end() - match.start() <= 70 and x + 61 <= width:
            spans.setdefault(x, []).append(y)
            if len(spans) > _MAX_HITS:
                return None
    frame = _WindowCrop(bgra, width)
    valid, attempts = set(), 0
    for x, rows in spans.items():
        if len(rows) < 32:
            continue
        for i, y in enumerate(rows):
            if i and y - rows[i - 1] <= 3:
                continue
            if i + 31 >= len(rows) or rows[i + 31] > y + 68:
                continue
            ox = math.floor((x + .5) * size[0] / width - .5)
            oy = math.floor((y + .5) * size[1] / height - .5)
            for dx, dy in ((0, 0), (0, -1), (-1, 0), (-1, -1), (0, 1), (1, 0)):
                pos = ox + dx, oy + dy
                if not all(0 <= v <= bound - 64 for v, bound in zip(pos, size)):
                    continue
                attempts += 1
                if attempts > 24:
                    return None
                try:
                    CompactStretch((0, 0, width, height), size, pos).read(frame, protocol)
                except FrameError:
                    continue
                valid.add(pos)
                break
    return next(iter(valid)) if len(valid) == 1 else None
