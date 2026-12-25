"""Game-only capture, including covered windows and missed grid moves."""
from dataclasses import replace
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from connection import ConnectionReader
from grid_locator import locate_stretched
from protocol import FrameError, encode_frame
from server import CompanionState, InventoryError, capture_loop
from test_compact_stretch import NATIVE, STRETCHED, ORIGIN, ScaledCapture
from test_connection import FakeWindows, scene
from test_geometry import FakeCapture
from test_pulse import pulse
from window import GameWindow, WindowFailure, WindowPixels
from window_capture import FramePending, GameCapture


class WindowTexture(FakeCapture):
    window_only = True

    def __init__(self):
        super().__init__(scene(1))
        self.begin = Mock(side_effect=lambda window: window.rect[2:])
        self.finish = Mock()


class WindowCaptureTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "calibration.json"
        self.windows = FakeWindows()
        self.windows.occluded = Mock(return_value=True)
        self.capture = WindowTexture()
        self.now = 0.
        self.reader = ConnectionReader(self.windows, "retail", self.path, clock=lambda: self.now)
        self.config = dict(x=8, y=8, cellSize=1, pollMs=100, paused=False)

    def read(self, tick, pos=(8, 8)):
        self.now += .2
        self.capture.image = scene(tick, pos)
        return self.reader.read(self.capture, self.config, "WCP1")

    def test_pet_cover_uses_local_pixels_even_on_left_monitor(self):
        window = self.windows.current = GameWindow(11, 22, 33, (-410, 10, 400, 300))
        pixels = WindowPixels(self.capture, self.windows, window, "retail")
        self.assertEqual(pixels.grab(-402, 18, 64, 64), self.capture.grab(8, 8, 64, 64))
        self.assertEqual(self.capture.rects[0], (8, 8, 64, 64))
        self.windows.occluded.assert_not_called()
        with self.assertRaisesRegex(WindowFailure, "window-occluded"):
            WindowPixels(FakeCapture(scene(1)), self.windows, window, "retail").grab(-402, 18, 64, 64)

    def test_missed_drag_under_cover_needs_three_new_ticks_before_saving(self):
        for tick in (1, 2, 3):
            self.read(tick)
        before = self.path.read_bytes()
        self.now += 6
        pos = (223, 162)
        for tick in (4, 5, 5, 6):
            self.assertIsNone(self.read(tick, pos))
            self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(self.read(7, pos)["tick"], 7)
        self.assertEqual(json.loads(self.path.read_text())["offset"], list(pos))
        self.assertEqual(self.capture.rects.count((0, 0, 400, 300)), 1)
        self.assertEqual(self.read(8, pos)["tick"], 8)
        self.assertLess(self.capture.rects[-1][2], 100)
        self.assertEqual(self.capture.begin.call_count, self.capture.finish.call_count)
        self.windows.occluded.assert_not_called()

    def test_minimize_wait_resume_and_frame_release(self):
        self.windows.current = replace(self.windows.current, minimized=True)
        with self.assertRaisesRegex(WindowFailure, "window-minimized"):
            self.read(1)
        self.capture.begin.assert_not_called()
        self.windows.current = replace(self.windows.current, minimized=False)
        self.capture.begin.side_effect = FramePending()
        with self.assertRaises(FramePending):
            self.read(2)
        self.capture.finish.assert_called_once()
        self.capture.begin.side_effect = lambda window: window.rect[2:]
        for tick in (3, 4, 5):
            message = self.read(tick)
        self.assertEqual(message["tick"], 5)

    def test_invalid_grid_limits_full_window_searches(self):
        self.capture.image = scene(1, (600, 400))
        for self.now in (0, .2, 1, 4, 5.1):
            with self.assertRaises(FrameError):
                self.reader.read(self.capture, self.config, "WCP1")
        self.assertFalse(self.path.exists())
        self.assertEqual(self.capture.rects.count((0, 0, 400, 300)), 2)
        self.assertEqual(self.capture.finish.call_count, 5)

    @patch("window_capture._Session")
    def test_window_reuse_and_device_failure_close_sessions(self, create):
        first, second = Mock(), Mock()
        window = self.windows.current
        first.identity, first.rect, first.crop = window.identity, window.rect, window.rect
        second.next_frame.side_effect = OSError("device lost")
        create.side_effect = [first, second]
        capture = GameCapture()
        self.assertEqual(capture.begin(window), (400, 300))
        capture.finish()
        with self.assertRaises(OSError):
            capture.begin(replace(window, started=44))
        first.close.assert_called_once()
        second.close.assert_called_once()
        self.assertIsNone(capture.session)
        with self.assertRaises(FramePending):
            capture.begin(window)
        self.assertEqual(create.call_count, 2)

    def test_invalid_payload_without_preview_does_not_kill_capture_loop(self):
        state, stop = CompanionState(), Mock()
        stop.is_set.side_effect = [False, False, True]
        self.capture.close = Mock()
        with patch("capture.ScreenCapture", return_value=self.capture), \
                patch("window.WindowsGameWindows", return_value=self.windows), \
                patch("connection.ConnectionReader", return_value=self.reader), \
                patch.object(self.reader, "read", side_effect=[InventoryError("invalid"), FramePending()]) as read, \
                patch("capture.to_bmp") as preview:
            capture_loop(state, stop)
        self.assertEqual(read.call_count, 2)
        preview.assert_not_called()
        self.capture.close.assert_called_once()

    def test_find_scaled_forever_code_only_after_crc_validation(self):
        window = GameWindow(11, 22, 33, (0, 0, *STRETCHED))
        width, height = STRETCHED
        x, y = (round(i * s / n) for i, s, n in zip(ORIGIN, STRETCHED, NATIVE))
        frame = bytearray(encode_frame(pulse(42), "WCF1"))
        background = bytearray(b"\x21\x10\x30\xff" * (width * height))
        for damaged in (False, True):
            if damaged:
                frame[30] ^= 1
            crop = ScaledCapture(window, frame, ORIGIN).grab(x, y, 65, 66)
            for row in range(66):
                start = ((y + row) * width + x) * 4
                background[start:start + 260] = crop[row * 260:row * 260 + 260]
                # Interpolation with the colored scene tints the first column.
                background[start] += 1
            self.assertEqual(locate_stretched(background, width, height, NATIVE, "WCF1"),
                             None if damaged else ORIGIN)
