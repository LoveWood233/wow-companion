"""Lost-grid recovery from tightly packed synthetic client frames."""
import unittest
from unittest.mock import patch

from grid_locator import locate_compact
from protocol import encode_frame, pixels_for_frame
from test_bridge import snapshot
from test_pulse import pulse


def plant(image, width, position, protocol="WCF1", *, light=223, duplicate=(None, None), damaged=False, message=None):
    frame = bytearray(encode_frame(message or snapshot(), protocol))
    if damaged:
        frame[42] ^= 1
    raw = pixels_for_frame(frame, 1)
    x, y = position
    column, row = duplicate
    for line in range(64):
        levels = raw[line * 256:(line + 1) * 256:4]
        if column is not None:
            levels = levels[:column] + levels[column - 1:]
        pixels = b"".join(bytes([light if v else 0]) * 3 + b"\xff" for v in levels)
        for _ in range(2 if row == line + 1 else 1):
            start = (width * y + x) * 4
            image[start:start + len(pixels)] = pixels
            y += 1


class LocatorTests(unittest.TestCase):
    def test_native_full_frame_with_grid_far_from_default_origin(self):
        width, height = 2560, 1440
        for protocol, light in (("WCF1", 223), ("WCP1", 217)):
            image = bytearray(b"\x40\x27\x30\xff" * width * height)
            plant(image, width, (2302, 1070), protocol, light=light, message=pulse())
            self.assertEqual(locate_compact(bytes(image), width, height, protocol), (2302, 1070))

    def test_edges_and_pixel_snapping(self):
        for pos, duplicate in [((0, 0), (None, None)), ((56, 32), (None, None)),
                               ((3, 8), (37, None)), ((3, 8), (None, 9)), ((55, 31), (37, 9)),
                               ((8, 4), (8, 9)), ((8, 4), (16, 9)), ((8, 4), (29, 9))]:
            with self.subTest(pos=pos, duplicate=duplicate):
                image = bytearray(b"\x80" * 120 * 96 * 4)
                plant(image, 120, pos, duplicate=duplicate)
                self.assertEqual(locate_compact(bytes(image), 120, 96, "WCF1"), pos)

    def test_rejects_invalid_frames_wrong_protocol_and_ambiguous_positions(self):
        image = bytearray(240 * 120 * 4)
        plant(image, 240, (4, 9), damaged=True)
        self.assertIsNone(locate_compact(bytes(image), 240, 120, "WCF1"))
        plant(image, 240, (82, 14))
        self.assertIsNone(locate_compact(bytes(image), 240, 120, "WCP1"))
        self.assertEqual(locate_compact(bytes(image), 240, 120, "WCF1"), (82, 14))
        plant(image, 240, (168, 54))
        self.assertIsNone(locate_compact(bytes(image), 240, 120, "WCF1"))

    def test_blue_channel_alone_cannot_authorize_position(self):
        image = bytearray(64 * 64 * 4)
        plant(image, 64, (0, 0))
        image[1::4] = bytes(64 * 64)
        image[2::4] = bytes(64 * 64)
        self.assertIsNone(locate_compact(bytes(image), 64, 64, "WCF1"))

    def test_bad_input_and_candidate_flood_are_bounded(self):
        for width, height in [(0, 1), (63, 65), (64, 64), (80, 64), (-10, -20)]:
            self.assertIsNone(locate_compact(b"", width, height, "WCF1"))
        self.assertIsNone(locate_compact(bytes(64 * 64 * 4), 64, 64, "unknown"))
        header = pixels_for_frame(encode_frame(pulse(), "WCF1"), 1)[:256]
        with patch("grid_locator._compact_frame") as decode:
            self.assertIsNone(locate_compact(header * 200, 128, 100, "WCF1"))
            decode.assert_not_called()


if __name__ == "__main__":
    unittest.main()
