"""Window-only game capture and local grid previews."""

from __future__ import annotations

import ctypes
import os
import struct
from window_capture import GameCapture


def enable_dpi_awareness() -> None:
    if os.name != "nt":
        return
    try:
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except (AttributeError, OSError):
        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(2)
        except (AttributeError, OSError):
            ctypes.windll.user32.SetProcessDPIAware()


class ScreenCapture(GameCapture):
    def __init__(self):
        if os.name != "nt":
            raise RuntimeError("真实游戏窗口采集仅支持 Windows")
        enable_dpi_awareness()
        super().__init__()


def to_bmp(bgra: bytes, width: int, height: int) -> bytes:
    header = struct.pack("<2sIHHI", b"BM", 54 + len(bgra), 0, 0, 54)
    dib = struct.pack("<IiiHHIIiiII", 40, width, -height, 1, 32, 0, len(bgra), 0, 0, 0, 0)
    return header + dib + bgra
