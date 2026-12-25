"""Drag notifications are local hints. Only the client's new live grid can confirm one."""
import json
from pathlib import Path
import tempfile
import unittest

from connection import ConnectionReader
from geometry import Image
from protocol import FrameError, decode_frame, encode_frame, pixels_for_frame
from test_bridge import snapshot
from test_connection import FakeWindows
from test_geometry import FakeCapture
from test_pulse import pulse
from window import GameWindow


def dock(**changes):
    return {"v": 1, "kind": "dock", "s": "test-session", "g": "Player-1-TEST", "id": 1,
            "ox": 8, "oy": 8, "x": 200, "y": 140, "cell": 1, **changes}


class DockTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "grid.json"
        self.windows = FakeWindows()
        self.windows.current = GameWindow(11, 22, 33, (80, 40, 400, 300))
        self.capture = FakeCapture(None)
        self.now = 0.0
        self.config = {"x": 88, "y": 48, "cellSize": 1, "pollMs": 100, "paused": False}
        self.protocol = "WCF1"
        self.reader = ConnectionReader(self.windows, "forever", self.path, clock=lambda: self.now)

    def read(self, message, pos=(8, 8), *, elapsed=.1):
        self.now += elapsed
        screen = bytearray(500 * 350 * 4)
        if message:
            size = self.config["cellSize"]
            raw = pixels_for_frame(encode_frame(message, self.protocol), size)
            stride = 64 * size * 4
            for row in range(64 * size):
                start = ((40 + pos[1] + row) * 500 + 80 + pos[0]) * 4
                screen[start:start + stride] = raw[row * stride:(row + 1) * stride]
        self.capture.image = Image(bytes(screen), 500, 350)
        return self.reader.read(self.capture, self.config, self.protocol)

    def connect(self):
        for tick in (1, 2, 3):
            self.read(snapshot(tick=tick))
        self.assertTrue(self.reader.proven)
        self.assertEqual(self.position(), [8, 8])

    def position(self):
        return json.loads(self.path.read_text(encoding="utf-8"))["offset"]

    def test_codec(self):
        for protocol in ("WCF1", "WCP1"):
            frame = bytearray(encode_frame(dock(), protocol))
            self.assertEqual(decode_frame(frame, protocol), dock())
            frame[40] ^= 1
            with self.assertRaisesRegex(FrameError, "CRC"):
                decode_frame(frame, protocol)
        for bad in (dict(v=True), dict(x=-1), dict(ox=16001), dict(oy=2.5), dict(cell=True),
                    dict(cell=0), dict(cell=7), dict(id=0), dict(g=""), dict(s="other*"),
                    dict(x=8, y=8), dict(extra=1)):
            with self.subTest(bad=bad), self.assertRaises(FrameError):
                encode_frame(dock(**bad))

    def test_two_clients_three_advances_and_persistence(self):
        for game, protocol, cell in (("forever", "WCF1", 2), ("retail", "WCP1", 1)):
            with self.subTest(game=game):
                self.config["cellSize"] = cell
                self.protocol = protocol
                self.reader = ConnectionReader(self.windows, game, self.path, clock=lambda: self.now)
                self.connect()
                target = (400 - cell * 64, 300 - cell * 64)
                original = self.config.copy()
                self.assertIsNone(self.read(dock(cell=cell, x=target[0], y=target[1])))
                self.assertFalse(self.reader.proven)
                self.assertIsNone(self.read(None))
                for tick in (3, 4, 4, 5):
                    self.assertIsNone(self.read(pulse(tick), target))
                    self.assertIsNone(self.reader.image)
                    self.assertEqual(self.position(), [8, 8])
                self.assertEqual(self.read(snapshot(tick=6), target)["tick"], 6)
                self.assertEqual(self.position(), list(target))
                self.assertEqual(self.reader.diagnostic["calibration"]["x"], 80 + target[0])
                self.assertEqual(original, self.config)
                self.reader = ConnectionReader(self.windows, game, self.path, clock=lambda: self.now)
                for tick in (7, 8, 9):
                    self.read(snapshot(tick=tick), target)
                self.assertTrue(self.reader.proven)

    def test_untrusted_coordinates_identity_and_unverified_source(self):
        self.assertIsNone(self.read(dock()))
        self.assertIsNone(self.reader.move_deadline)
        self.connect()
        for bad in (dict(g="Player-OTHER"), dict(s="other"), dict(cell=2), dict(ox=20),
                    dict(oy=24), dict(x=337), dict(y=237)):
            with self.subTest(bad=bad):
                self.assertIsNone(self.read(dock(**bad)))
                self.assertIsNone(self.reader.move_deadline)
                self.assertTrue(self.reader.proven)

    def test_chained_moves_ignore_replays(self):
        self.connect()
        self.read(dock())
        self.read(pulse(4), (200, 140))
        self.read(dock(id=2, ox=200, oy=140, x=48, y=65), (200, 140))
        self.read(dock(id=2, ox=48, oy=65), (48, 65))
        for tick in (5, 6, 7):
            self.read(pulse(tick), (48, 65))
        self.assertEqual(self.position(), [48, 65])
        self.assertIsNone(self.read(dock(id=1, ox=48, oy=65), (48, 65)))
        self.assertTrue(self.reader.proven)

    def test_recent_verified_source_survives_a_torn_drag_frame_but_not_a_restart(self):
        self.connect()
        self.reader.reader.next_search = self.now + 1
        with self.assertRaises(FrameError):
            self.read(None)
        self.assertIsNone(self.read(dock()))
        self.assertIsNotNone(self.reader.move_deadline)
        for tick in (4, 5, 6):
            self.read(snapshot(tick=tick), (200, 140))
        self.assertEqual(self.position(), [200, 140])
        self.reader.reset()
        self.read(snapshot(tick=7), (200, 140))
        self.read(dock(ox=200, oy=140, id=2, x=8, y=8), (200, 140))
        self.assertIsNone(self.reader.move_deadline)

    def test_expired_or_offline_source_cannot_authorize_a_move(self):
        self.connect()
        self.read(dock(), elapsed=5.1)
        self.assertIsNone(self.reader.move_deadline)
        self.read(snapshot(tick=4, online=False))
        self.read(dock())
        self.assertIsNone(self.reader.move_deadline)

    def test_timeout_reverts_to_last_good_anchor(self):
        self.connect()
        self.read(dock())
        self.assertIsNone(self.read(None))
        self.assertIsNone(self.read(snapshot(tick=5), elapsed=7))
        for tick in (6, 7):
            self.read(snapshot(tick=tick))
        self.assertTrue(self.reader.proven)
        self.assertEqual(self.position(), [8, 8])

    def test_aborts_on_foreign_heartbeat_and_new_process(self):
        self.connect()
        self.read(dock())
        self.read(snapshot(tick=4), (200, 140))
        self.assertIsNone(self.read(snapshot(tick=5, guid="Player-OTHER"), (200, 140)))
        self.assertIsNone(self.reader.move_deadline)
        self.assertEqual(self.position(), [8, 8])
        for tick in (6, 7, 8):
            self.read(snapshot(tick=tick))
        self.read(dock(id=2))
        self.windows.current = GameWindow(11, 22, 99, (80, 40, 400, 300))
        self.read(snapshot(tick=9))
        self.assertIsNone(self.reader.move_deadline)
        self.assertFalse(self.reader.proven)
        self.assertEqual(self.position(), [8, 8])
