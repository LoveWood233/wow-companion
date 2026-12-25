"""Windows Graphics Capture for a verified WoW HWND. All COM objects live on the capture thread."""
from __future__ import annotations

import ctypes as c
from ctypes import wintypes as w
from contextlib import ExitStack
from functools import lru_cache
import time
from uuid import UUID


# ABI from windows.graphics.capture.h, windows.graphics.capture.interop.h,
# windows.graphics.directx.direct3d11.interop.h and d3d11.h in the Windows SDK.
P, U, I = c.c_void_p, c.c_uint32, c.c_int32
BGRA8 = 87  # DXGI_FORMAT_B8G8R8A8_UNORM
ITEM_INTEROP = "3628e81b-3cac-4c60-b7f4-23ce0e0c3356"
ITEM = "79c3f95b-31f7-4ec2-a464-632ef5d30760"
POOL_STATICS = "589b103f-6bbc-5df5-a991-02e28b3b66d5"
SESSION2 = "2c39ae40-7d2e-5044-804e-8b6799d4cf9e"
SESSION5 = "67c0ea62-1f85-5061-925a-239be0ac09cb"
SESSION6 = "d7419236-be20-5e9f-bcd6-c4e98fd6afdc"
DXGI_DEVICE = "54ec77fa-1377-44e6-8c32-88fd5f44c84c"
DXGI_ACCESS = "a9b3d012-3df2-4ee3-b8d1-8695f457d3c1"
TEXTURE = "6f15aaf2-d208-4e89-9ab4-489535d34f9c"
CLOSABLE = "30d5a829-7fa4-4026-83bb-d75bae4ea99e"


class FramePending(Exception):
    """The compositor has not submitted another frame yet."""


class _Size(c.Structure):
    _fields_ = [("width", I), ("height", I)]


class _TextureDesc(c.Structure):
    _fields_ = [(field, U) for field in ("width", "height", "mips", "array_size", "format",
                                         "samples", "quality", "usage", "bind", "access", "misc")]


class _Box(c.Structure):
    _fields_ = [(field, U) for field in ("left", "top", "front", "right", "bottom", "back")]


class _Map(c.Structure):
    _fields_ = [("data", P), ("pitch", U), ("depth", U)]


@lru_cache(maxsize=16)
def _iid(value):
    return (c.c_ubyte * 16).from_buffer_copy(UUID(value).bytes_le)


def _check(hr):
    if hr < 0:
        raise c.WinError(hr)


def _dll(library, name, result, *types):
    fn = getattr(library, name)
    fn.restype, fn.argtypes = result, types
    return fn


def _invoke(obj, slot, types=(), args=(), result=I):
    if not obj:
        raise OSError("Missing graphics interface")
    table = c.cast(obj, c.POINTER(c.POINTER(P))).contents
    fn = c.WINFUNCTYPE(result, P, *types)(table[slot])
    hr = fn(obj, *args)
    if result is I:
        _check(hr)


def _query(obj, iid):
    out = P()
    _invoke(obj, 0, (P, P), (_iid(iid), c.byref(out)))
    return out


def _release(obj):
    if obj:
        _invoke(obj, 2, result=U)
        obj.value = None


def _close(obj):
    if not obj:
        return
    try:
        closable = _query(obj, CLOSABLE)
        try:
            _invoke(closable, 6)
        finally:
            _release(closable)
    except OSError:
        pass
    finally:
        _release(obj)


def _factory(runtime, name, iid):
    string, result = P(), P()
    name = "Windows.Graphics.Capture." + name
    create = _dll(runtime, "WindowsCreateString", I, w.LPCWSTR, U, P)
    _check(create(name, len(name), c.byref(string)))
    try:
        activate = _dll(runtime, "RoGetActivationFactory", I, P, P, P)
        _check(activate(string, _iid(iid), c.byref(result)))
        return result
    finally:
        _dll(runtime, "WindowsDeleteString", I, P)(string)


def _configure(session, iid, kind, value):
    try:
        option = _query(session, iid)
        try:
            _invoke(option, 7, (kind,), (value,))
        finally:
            _release(option)
    except OSError:
        # Older Windows builds omit the cursor or update-interval property.
        pass


def _client_crop(window, frame_size):
    """Crop a framed window to its client. Borderless games can expose a native-size texture."""
    x, y, width, height = window.rect
    fw, fh = frame_size
    if (fw, fh) == (width, height):
        return 0, 0, width, height
    bounds = w.RECT()
    dwm = _dll(c.WinDLL("dwmapi"), "DwmGetWindowAttribute", I, w.HWND, U, P, U)
    rect = _dll(c.WinDLL("user32"), "GetWindowRect", w.BOOL, w.HWND, P)
    for valid in (lambda: dwm(window.handle, 9, c.byref(bounds), c.sizeof(bounds)) >= 0,
                  lambda: rect(window.handle, c.byref(bounds))):
        if valid() and (bounds.right - bounds.left, bounds.bottom - bounds.top) == (fw, fh):
            left, top = x - bounds.left, y - bounds.top
            if 0 <= left <= fw - width and 0 <= top <= fh - height:
                return left, top, width, height
    if fw <= width <= fw * 1.05 and fh <= height <= fh * 1.05:
        return 0, 0, fw, fh
    raise OSError("Window capture bounds changed")


class _Session:
    def __init__(self, window):
        self.identity = window.identity
        self.rect = window.rect
        self.device, self.context, self.pool, self.session = P(), P(), P(), P()
        self.frame, self.texture, self.staging = P(), P(), P()
        self.stage_size = None
        self.stack = ExitStack()
        try:
            self._start(window)
        except BaseException:
            self.close()
            raise
        self.last_frame = time.monotonic()

    def _start(self, window):
        runtime = c.WinDLL("combase")
        _check(_dll(runtime, "RoInitialize", I, U)(1))
        self.stack.callback(_dll(runtime, "RoUninitialize", None))
        d3d = c.WinDLL("d3d11")
        device = _dll(d3d, "D3D11CreateDevice", I, P, I, P, U, P, U, U, P, P, P)
        _check(device(None, 1, None, 0x20, None, 0, 7, c.byref(self.device), None, c.byref(self.context)))
        self.stack.callback(_release, self.device)
        self.stack.callback(_release, self.context)
        with ExitStack() as args:
            dxgi = _query(self.device, DXGI_DEVICE)
            args.callback(_release, dxgi)
            create = _dll(d3d, "CreateDirect3D11DeviceFromDXGIDevice", I, P, P)
            win_device = P()
            _check(create(dxgi, c.byref(win_device)))
            self.stack.callback(_close, win_device)
            interop = _factory(runtime, "GraphicsCaptureItem", ITEM_INTEROP)
            args.callback(_release, interop)
            item = P()
            _invoke(interop, 3, (w.HWND, P, P), (window.handle, _iid(ITEM), c.byref(item)))
            self.stack.callback(_release, item)
            size = _Size()
            _invoke(item, 7, (P,), (c.byref(size),))
            self.frame_size = size.width, size.height
            if min(self.frame_size) < 64 or size.width * size.height > 40_000_000:
                raise OSError("Unsupported window dimensions")
            self.crop = _client_crop(window, self.frame_size)
            factory = _factory(runtime, "Direct3D11CaptureFramePool", POOL_STATICS)
            args.callback(_release, factory)
            _invoke(factory, 6, (P, I, I, _Size, P), (win_device, BGRA8, 2, size, c.byref(self.pool)))
            self.stack.callback(_close, self.pool)
            _invoke(self.pool, 10, (P, P), (item, c.byref(self.session)))
            self.stack.callback(_close, self.session)
        _configure(self.session, SESSION2, c.c_ubyte, 0)
        _configure(self.session, SESSION5, c.c_int64, 500_000)
        _configure(self.session, SESSION6, c.c_ubyte, 0)
        _invoke(self.session, 6)

    def next_frame(self):
        # Drain the bounded queue so a foreground switch never replays old frames.
        for _ in range(2):
            frame = P()
            _invoke(self.pool, 7, (P,), (c.byref(frame),))
            if not frame:
                break
            _close(self.frame)
            self.frame = frame
        if not self.frame:
            if time.monotonic() - self.last_frame > 2:
                raise OSError("No new game window frames")
            raise FramePending()
        self.last_frame = time.monotonic()
        size = _Size()
        _invoke(self.frame, 8, (P,), (c.byref(size),))
        if (size.width, size.height) != self.frame_size:
            raise OSError("Window texture resized")
        with ExitStack() as args:
            surface = P()
            _invoke(self.frame, 6, (P,), (c.byref(surface),))
            args.callback(_release, surface)
            access = _query(surface, DXGI_ACCESS)
            args.callback(_release, access)
            _invoke(access, 3, (P, P), (_iid(TEXTURE), c.byref(self.texture)))
        desc = _TextureDesc()
        _invoke(self.texture, 10, (P,), (c.byref(desc),), None)
        if desc.width < size.width or desc.height < size.height or desc.format != BGRA8:
            raise OSError("Invalid window texture")

    def read(self, x, y, width, height):
        left, top, cw, ch = self.crop
        if not self.texture or not (0 <= x < x + width <= cw and 0 <= y < y + height <= ch):
            raise OSError("Invalid game window crop")
        if self.stage_size != (width, height):
            _release(self.staging)
            self.stage_size = None
            desc = _TextureDesc(width, height, 1, 1, BGRA8, 1, 0, 3, 0, 0x20000, 0)
            _invoke(self.device, 5, (P, P, P), (c.byref(desc), None, c.byref(self.staging)))
            self.stage_size = (width, height)
        box = _Box(left + x, top + y, 0, left + x + width, top + y + height, 1)
        _invoke(self.context, 46, (P, U, U, U, U, P, U, P),
                (self.staging, 0, 0, 0, 0, self.texture, 0, c.byref(box)), None)
        mapped = _Map()
        _invoke(self.context, 14, (P, U, U, U, P), (self.staging, 0, 1, 0, c.byref(mapped)))
        try:
            if not mapped.data or mapped.pitch < width * 4:
                raise OSError("Invalid texture stride")
            if mapped.pitch == width * 4:
                return c.string_at(mapped.data, width * height * 4)
            return b"".join(c.string_at(mapped.data + row * mapped.pitch, width * 4) for row in range(height))
        finally:
            _invoke(self.context, 15, (P, U), (self.staging, 0), None)

    def finish(self):
        _release(self.texture)
        _close(self.frame)

    def close(self):
        self.finish()
        _release(self.staging)
        self.stack.close()


class GameCapture:
    """Own exactly one window session. A new game process always needs a new session."""

    window_only = True

    def __init__(self):
        self.session = None
        self.retry_at = 0.

    def begin(self, window):
        if self.session and (window.identity != self.session.identity or self.session.rect != window.rect):
            self.close()
        if time.monotonic() < self.retry_at:
            raise FramePending()
        try:
            if not self.session:
                self.session = _Session(window)
            self.session.next_frame()
            return self.session.crop[2:]
        except OSError:
            self.close()
            self.retry_at = time.monotonic() + 1.
            raise

    def grab(self, x, y, width, height):
        return self.session.read(x, y, width, height)

    def finish(self):
        if self.session:
            self.session.finish()

    def close(self):
        if self.session:
            self.session.close()
            self.session = None
