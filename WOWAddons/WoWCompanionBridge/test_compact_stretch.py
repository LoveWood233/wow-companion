"""One-pixel Forever grid in a client stretched by the window compositor."""
import json
import math
from pathlib import Path
import tempfile
import unittest

from connection import ConnectionReader
from protocol import FrameError, encode_frame, pixels_for_frame
from test_bridge import snapshot
from test_connection import FakeWindows
from test_grid_move import dock
from test_pulse import pulse
from window import GameWindow


NATIVE = (2560, 1440)
STRETCHED = (2576, 1460)
ORIGIN = (29, 930)


class MonitorWindows(FakeWindows):
    def monitor_size(self, window):
        return NATIVE


class ScaledCapture:
    """Render only the requested crop, mapping destination pixel centers to source pixels."""
    def __init__(self, window, frame, origin, duplicate=(None, None)):
        self.rect, self.origin = window.rect, origin
        self.grid = pixels_for_frame(frame, 1)
        self.duplicate = duplicate

    def grab(self, x, y, width, height):
        def axis(start, length, i):
            scale = NATIVE[i] / self.rect[i + 2]
            for p in range(start, start + length):
                src = (p - self.rect[i] + .5) * scale - .5 - self.origin[i]
                yield math.floor(src), src % 1

        column, row = self.duplicate

        def level(i, j):
            # A snapped texture repeats its last pixel before the screen is scaled.
            if column is not None and i >= column:
                i -= 1
            if row is not None and j >= row:
                j -= 1
            if 0 <= i < 64 and 0 <= j < 64:
                return 217 if self.grid[(j * 64 + i) * 4] else 0
            return 35 + (i + j) % 17

        result = bytearray()
        xs = list(axis(x, width, 0))
        for j, dy in axis(y, height, 1):
            for i, dx in xs:
                a = level(i, j) * (1 - dx) + level(i + 1, j) * dx
                b = level(i, j + 1) * (1 - dx) + level(i + 1, j + 1) * dx
                gray = round(a * (1 - dy) + b * dy)
                result.extend((gray, gray, gray, 255))
        return bytes(result)


class CompactStretchTests(unittest.TestCase):
    config = {"x": ORIGIN[0], "y": ORIGIN[1], "cellSize": 1, "pollMs": 100, "paused": False}

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "grid.json"
        self.windows = FakeWindows()
        self.windows.current = GameWindow(11, 22, 33, (0, 0, *NATIVE))
        self.reader = ConnectionReader(self.windows, "forever", self.path)

    def read(self, message, origin=ORIGIN, *, protocol="WCF1", corrupt=False, duplicate=(None, None)):
        frame = bytearray(encode_frame(message, protocol))
        if corrupt:
            frame[30] ^= 1
        capture = ScaledCapture(self.windows.current, frame, origin, duplicate)
        return self.reader.read(capture, self.config, "WCF1")

    def confirm(self, tick, origin=ORIGIN):
        before = self.path.read_bytes() if self.path.exists() else None
        for t in (tick, tick, tick + 1):
            self.assertIsNone(self.read(pulse(t), origin))
        self.assertEqual(self.path.read_bytes() if self.path.exists() else None, before)
        player = snapshot(tick=tick + 2, seq=tick + 2, spec=0, **{"class": "PALADIN"})
        self.assertEqual(self.read(player, origin), player)
        saved = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(saved["size"], list(NATIVE))
        self.assertEqual(saved["offset"], list(origin))

    def stretch(self):
        self.confirm(1)
        self.windows.current = GameWindow(11, 22, 33, (-8, -10, *STRETCHED))
        self.confirm(4)

    def test_monitor_size_before_first_calibration(self):
        self.windows = MonitorWindows()
        self.windows.current = GameWindow(11, 22, 33, (0, 0, *STRETCHED))
        self.reader = ConnectionReader(self.windows, "forever", self.path)
        self.confirm(1)

    def test_snapped_columns_and_rows_before_and_after_stretch(self):
        tick = 1
        for rect in ((0, 0, *NATIVE), (-8, -10, *STRETCHED)):
            self.windows.current = GameWindow(11, 22, 33, rect)
            for duplicate in ((37, None), (None, 9), (37, 9)):
                with self.subTest(rect=rect, duplicate=duplicate):
                    for t in (tick, tick + 1):
                        self.assertIsNone(self.read(pulse(t), duplicate=duplicate))
                    player = snapshot(tick=tick + 2, seq=tick + 2, spec=0, **{"class": "PALADIN"})
                    self.assertEqual(self.read(player, duplicate=duplicate), player)
                    image = self.reader.image
                    self.assertEqual((image.width, image.height), (64, 64))
                    self.assertEqual(image.pixels, pixels_for_frame(encode_frame(player, "WCF1"), 1))
                    with self.assertRaises(FrameError):
                        self.read(player, duplicate=duplicate, corrupt=True)
                    self.assertFalse(self.reader.proven)
                tick += 3

    def test_rejects_invalid_grid_and_requires_new_heartbeats(self):
        self.stretch()
        for tick, error, options in ((7, "CRC", {"corrupt": True}), (11, "另一个", {"protocol": "WCP1"})):
            with self.subTest(error=error), self.assertRaisesRegex(FrameError, error):
                self.read(pulse(tick), **options)
            self.assertFalse(self.reader.proven)
            self.confirm(tick + 1)

    def test_drag_uses_original_pixels_even_after_restart(self):
        self.stretch()
        target = (1685, 723)
        self.assertIsNone(self.read(dock(ox=ORIGIN[0], oy=ORIGIN[1], x=target[0], y=target[1])))
        self.assertFalse(self.reader.proven)
        self.confirm(7, target)
        self.reader = ConnectionReader(self.windows, "forever", self.path)
        self.confirm(10, target)


if __name__ == "__main__":
    unittest.main()
