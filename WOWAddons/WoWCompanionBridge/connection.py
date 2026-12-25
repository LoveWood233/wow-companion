"""Window-bound recovery and calibration persistence. Only CRC-valid advancing heartbeats commit a position."""
from __future__ import annotations

from datetime import datetime, timezone
from contextlib import nullcontext
from dataclasses import replace
import json
import math
import os
from pathlib import Path
import time

from geometry import DATA_ERRORS, AdaptiveCaptureReader, CompactStretch, Geometry
from grid_locator import locate_compact, locate_stretched
from protocol import FrameError
from window import WindowFailure, WindowPixels


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class ConnectionReader:
    def __init__(self, windows, game: str, path: Path | None = None, *, clock=time.monotonic):
        self.windows, self.game, self.path, self.clock = windows, game, path, clock
        self.reader = AdaptiveCaptureReader(clock=clock)
        self.window = None
        self.signature = None
        self.anchor = None
        self.stretch = None
        self.last_heartbeat = None
        self.last_advance = None
        self.proven = False
        self.transient_error = False
        self.image = None
        self.fallback = None
        self.last_move = None
        self.move_source = None
        self.move_deadline = None
        self.next_discovery = 0.0
        self.next_relocation = 0.0
        self.discovery_reason = "window-missing"
        self.diagnostic = {"phase": "locating", "reason": None, "attempts": 0, "consecutive": 0,
                           "lastFrameAt": None, "calibratedAt": None, "retrySeconds": 0, "calibration": None}

    def reset(self):
        self.move_source = None
        self.move_deadline = None
        self.reader = AdaptiveCaptureReader(clock=self.clock)
        self.window = None
        self.last_heartbeat, self.last_advance = None, None
        self.proven = False
        self.transient_error = False
        self.next_discovery = 0.0
        self.next_relocation = 0.0
        self.diagnostic.update(phase="locating", reason=None, consecutive=0, retrySeconds=0)

    def blocked(self, code: str):
        self.move_source = None
        self.proven = False
        self.transient_error = False
        if code != "heartbeat-stale":
            self.last_heartbeat, self.last_advance = None, None
        self.diagnostic.update(phase="blocked", reason=code, consecutive=0)

    @property
    def source_token(self):
        """Internal provenance only. It is never included in the public diagnostic response."""
        return (self.game, self.window.identity, self.signature) if self.window is not None else None

    def _load(self, basis):
        if self.path is None or not self.path.exists():
            return None
        try:
            value = json.loads(self.path.read_text(encoding="utf-8"))
            if value["game"] != self.game or value["basis"] != basis:
                return None
            numbers = [*value["offset"], *value["size"], *value["sample"]]
            if (len(value["offset"]) != 2 or len(value["size"]) != 2 or len(value["sample"]) != 4
                    or not all(type(n) in (float, int) and math.isfinite(n) for n in numbers)
                    or not all(-1400 <= n <= 32768 for n in value["offset"])
                    or not all(64 <= n <= 32768 for n in value["size"])
                    or not all(0 <= n <= 18 for n in value["sample"][:2])
                    or not all(1 <= n <= 18 for n in value["sample"][2:])):
                return None
            return value
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def _position(self, config, protocol, window):
        self.move_source = None
        self.move_deadline = None
        self.reader = AdaptiveCaptureReader(clock=self.clock)
        wx, wy, width, height = window.rect
        if self.anchor:
            sx, sy = width / self.anchor["size"][0], height / self.anchor["size"][1]
            ox, oy = self.anchor["offset"]
            cx, cy, px, py = self.anchor["sample"]
            rect = (round(wx + ox * sx), round(wy + oy * sy), math.ceil(64 * px * sx), math.ceil(64 * py * sy))
            self.reader.geometry = Geometry(rect, cx * sx, cy * sy, px * sx, py * sy)
            x, y = rect[:2]
        elif wx <= config["x"] < wx + width and wy <= config["y"] < wy + height:
            x, y = config["x"], config["y"]
        else:
            # The bundled addon defaults to an eight-pixel client offset. Saved fullscreen coordinates also serve as local offsets.
            x = wx + (config["x"] if 0 <= config["x"] < width else 8)
            y = wy + (config["y"] if 0 <= config["y"] < height else 8)
        x = min(max(wx, x), wx + width - 64)
        y = min(max(wy, y), wy + height - 64)
        effective = {**config, "x": x, "y": y}
        self.reader.signature = (x, y, config["cellSize"], protocol)
        self.window, self.effective = window, effective
        self.stretch = None
        if config["cellSize"] == 1:
            size = self.anchor["size"] if self.anchor else self.windows.monitor_size(window)
            offset = self.anchor["offset"] if self.anchor else (x - wx, y - wy)
            if (size and tuple(size) != (width, height)
                    and all(isinstance(n, int) for n in (*size, *offset))
                    and all(64 <= s <= current <= 1.05 * s and 0 <= pos <= s - 64
                            for s, current, pos in zip(size, (width, height), offset))):
                self.stretch = CompactStretch(window.rect, size, offset)
        relative = (wx + (config["x"] if 0 <= config["x"] <= width - 64 else 8),
                    wy + (config["y"] if 0 <= config["y"] <= height - 64 else 8))
        self.fallback = relative if relative != (x, y) else None
        self.last_heartbeat, self.last_advance = None, None
        self.proven = False
        self.transient_error = False
        self.diagnostic.update(phase="locating", reason=None, consecutive=0,
                               attempts=self.diagnostic["attempts"] + 1)

    def _follow_move(self, message, protocol):
        # A motion packet can name one small rectangle, but cannot prove a new
        # connection, renew a heartbeat or overwrite the last confirmed anchor.
        identity = message["g"], message["s"]
        now = self.clock()
        if not self.move_source:
            return
        confirmed, advanced_at = self.move_source
        previous = self.last_heartbeat or confirmed
        if (now - advanced_at > 5 or confirmed[1:3] != identity or previous[1:3] != identity
                or previous[3] < confirmed[3]
                or confirmed[0] is not None and previous[0] not in (None, confirmed[0])):
            return
        if self.last_move and self.last_move[0] == identity and message["id"] <= self.last_move[1]:
            return
        wx, wy, width, height = self.window.rect
        grid = self.reader.geometry
        if self.stretch and self.stretch.verified:
            width, height = self.stretch.size
        x, y, cell = message["x"], message["y"], message["cell"]
        old_x, old_y = grid.rect[:2] if grid else (self.effective["x"], self.effective["y"])
        px, py = (grid.pitch_x, grid.pitch_y) if grid else (self.effective["cellSize"],) * 2
        if (abs(old_x - wx - message["ox"]) > 2 or abs(old_y - wy - message["oy"]) > 2
                or abs(px - cell) > .25 or abs(py - cell) > .25
                or x + 64 * cell > width or y + 64 * cell > height):
            return
        self.last_move = identity, message["id"]
        self.last_heartbeat = (previous[0] or confirmed[0], *previous[1:])
        if self.last_advance is None:
            self.last_advance = advanced_at
        self.move_deadline = now + 6
        self.effective = {**self.effective, "x": wx + x, "y": wy + y, "cellSize": cell}
        self.reader = AdaptiveCaptureReader(clock=self.clock)
        self.reader.signature = (wx + x, wy + y, cell, protocol)
        if self.stretch and self.stretch.verified:
            self.stretch = CompactStretch(self.window.rect, (width, height), (x, y))
        else:
            self.stretch = None
        # The sender still occupies the old position during the announcement.
        # Poll only the exact destination until the short announcement has ended.
        self.reader.next_search = now + .8
        self.fallback = None
        self.proven = False
        self.transient_error = True
        self.diagnostic.update(phase="locating", reason="grid-unreadable", consecutive=0, retrySeconds=0)

    def _commit(self, config):
        grid = self.reader.geometry
        if grid is None:
            n = self.effective["cellSize"]
            grid = Geometry((self.effective["x"], self.effective["y"], 64 * n, 64 * n), n / 2, n / 2, n, n)
        wx, wy, width, height = self.window.rect
        if self.stretch and self.stretch.verified:
            width, height = self.stretch.size
        value = {"game": self.game, "basis": [config["x"], config["y"], config["cellSize"]],
                 "offset": [grid.rect[0] - wx, grid.rect[1] - wy], "size": [width, height],
                 "sample": [grid.center_x, grid.center_y, grid.pitch_x, grid.pitch_y]}
        if self.path is not None and value != self.anchor:
            temporary = self.path.with_name(self.path.name + ".tmp")
            try:
                temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
                os.replace(temporary, self.path)
            except OSError:
                self.diagnostic.update(phase="error", reason="calibration-save-failed")
                raise WindowFailure("calibration-save-failed")
        self.anchor = value
        self.move_deadline = None
        self.proven = True
        self.transient_error = False
        # Persist the addon's coordinates. Show the actual screen position in diagnostics.
        if self.stretch and self.stretch.verified:
            sx, sy = self.stretch.sx, self.stretch.sy
            x, y = self.stretch.offset
            grid = Geometry((wx + round(x * sx), wy + round(y * sy), math.ceil(64 * sx), math.ceil(64 * sy)),
                            .5 * sx, .5 * sy, sx, sy)
        self.diagnostic.update(phase="connected", reason=None, calibratedAt=stamp(),
                               calibration={"x": grid.rect[0], "y": grid.rect[1], "pitchX": grid.pitch_x, "pitchY": grid.pitch_y})

    def _read_grid(self, pixels, protocol):
        if self.stretch:
            self.reader.image = None
            try:
                message, self.reader.image = self.stretch.read(pixels, protocol)
            except DATA_ERRORS:
                raise
            except FrameError:
                if self.stretch.verified:
                    raise
            else:
                x, y = self.stretch.offset
                wx, wy = self.window.rect[:2]
                self.reader.geometry = Geometry((wx + x, wy + y, 64, 64), .5, .5, 1, 1)
                self.fallback = None
                return message
        message = self.reader.read(pixels, self.effective, protocol)
        self.stretch = None
        return message

    def _relocate(self, pixels, config, protocol):
        """A window search supplies a hint only. The normal three-heartbeat proof still applies."""
        if (not pixels.direct or config["cellSize"] != 1 or self.move_deadline is not None
                or self.clock() < self.next_relocation):
            return False
        self.next_relocation = self.clock() + 5
        raw = pixels.search_frame()
        if not raw:
            return False
        wx, wy, width, height = self.window.rect
        size = self.windows.monitor_size(self.window)
        offset = None
        if size and tuple(size) != (width, height):
            offset = locate_stretched(raw, width, height, size, protocol)
        if offset is None:
            size = width, height
            offset = locate_compact(raw, width, height, protocol)
        if offset is None:
            return False
        x, y = wx + offset[0], wy + offset[1]
        self.effective = {**config, "x": x, "y": y}
        self.reader = AdaptiveCaptureReader(clock=self.clock)
        self.reader.signature = (x, y, 1, protocol)
        self.stretch = (CompactStretch(self.window.rect, size, offset)
                        if tuple(size) != (width, height) else None)
        self.last_heartbeat = self.last_advance = self.move_source = self.fallback = None
        self.proven = self.transient_error = False
        self.diagnostic.update(phase="validating", reason=None, consecutive=0, retrySeconds=0)
        return True

    def read(self, capture, config, protocol, *, commit_guard=None):
        self.image = None
        basis = [config["x"], config["y"], config["cellSize"]]
        signature = (*basis, protocol)
        if signature != self.signature:
            self.signature = signature
            self.anchor = self._load(basis)
            self.reset()
        window = self.windows.inspect(self.window.handle, self.game) if self.window else None
        if window is None:
            if self.clock() < self.next_discovery:
                self.diagnostic["retrySeconds"] = round(max(0, self.next_discovery - self.clock()), 1)
                raise WindowFailure(self.discovery_reason)
            self.next_discovery = self.clock() + 1
            found = [item for item in self.windows.discover(self.game)
                     if item.minimized or item.rect[2] >= 64 and item.rect[3] >= 64]
            if not found:
                self.discovery_reason = "window-missing"
                raise WindowFailure("window-missing")
            visible = [item for item in found if item.visible and not item.minimized]
            if len(visible) > 1 or (not visible and len(found) > 1):
                self.discovery_reason = "multiple-windows"
                raise WindowFailure("multiple-windows")
            window = (visible or found)[0]
            self.next_discovery = 0.0
        if window.minimized:
            raise WindowFailure("window-minimized")
        if not window.visible:
            raise WindowFailure("window-hidden")
        if window.rect[2] < 64 or window.rect[3] < 64:
            raise WindowFailure("grid-unreadable")
        direct = getattr(capture, "window_only", False) is True
        try:
            client = window
            if direct:
                width, height = capture.begin(window)
                client = replace(window, rect=(*window.rect[:2], width, height))
            pixels = WindowPixels(capture, self.windows, window, self.game, client=client)
            return self._read_client(pixels, client, config, protocol, commit_guard)
        finally:
            if direct:
                capture.finish()

    def _read_client(self, pixels, window, config, protocol, commit_guard):
        if self.window is None or (window.identity, window.rect) != (self.window.identity, self.window.rect):
            self._position(config, protocol, window)
        if self.move_deadline is not None and (self.clock() >= self.move_deadline or not self.last_heartbeat):
            self._position(config, protocol, window)
        searched = self.clock() >= self.reader.next_search
        try:
            message = self._read_grid(pixels, protocol)
        except DATA_ERRORS:
            if self.move_deadline is not None:
                return None
            self.image = self.reader.image
            raise
        except FrameError as exc:
            if self.move_deadline is not None:
                # Do not publish unverified pixels or run the generic fallback
                # while the grid is still travelling to its announced position.
                self.diagnostic.update(phase="validating", reason=None, consecutive=0)
                return None
            self.proven = False
            # Unreadable pixels, CRC or the selected magic can retain already-verified bulk parts.
            # Every bad frame is still discarded. Foreign protocols and invalid messages reset.
            self.transient_error = str(exc) in {
                "CRC 校验失败，等待下一完整帧", "网格像素模糊或被遮挡，请检查缩放、位置和 HDR",
                f"未找到 {protocol} 网格，请检查坐标、大小和游戏画面"}
            if not self.transient_error:
                self.move_source = None
            self.last_heartbeat, self.last_advance = None, None
            # A malformed payload or a bad checksum is different from an absent grid.
            unreadable = str(exc) in {"网格像素模糊或被遮挡，请检查缩放、位置和 HDR",
                                      f"未找到 {protocol} 网格，请检查坐标、大小和游戏画面"}
            if unreadable and self._relocate(pixels, config, protocol):
                return None
            self.diagnostic.update(phase="locating", reason="grid-unreadable" if unreadable else "grid-invalid", consecutive=0,
                                   retrySeconds=round(max(0, self.reader.next_search - self.clock()), 1))
            if self.fallback is not None and searched:
                previous = (self.effective["x"], self.effective["y"])
                self.effective = {**self.effective, "x": self.fallback[0], "y": self.fallback[1]}
                self.fallback = previous
                self.reader = AdaptiveCaptureReader(clock=self.clock)
                self.reader.signature = (self.effective["x"], self.effective["y"], config["cellSize"], protocol)
                self.reader.next_search = self.clock() + 2
            raise
        if message.get("kind") == "dock":
            self._follow_move(message, protocol)
            return None
        if self.move_deadline is None:
            self.image = self.reader.image
        self.diagnostic["lastFrameAt"] = stamp()
        self.next_relocation = max(self.next_relocation, self.clock() + 1)
        self.diagnostic["retrySeconds"] = 0
        kind = message.get("kind")
        if kind is None or kind == "pulse":
            previous = self.last_heartbeat
            if kind == "pulse":
                identity = (message["g"], message["s"])
                account = previous[0] if previous is not None and previous[1:3] == identity else None
                heartbeat = (account, *identity, message["t"])
            else:
                heartbeat = (message["account"], message["guid"], message["session"], message["tick"])
            if self.move_source and (heartbeat[1:3] != self.move_source[0][1:3]
                                     or not message.get("on", message.get("online"))):
                self.move_source = None
            if self.move_deadline is not None:
                grid = self.reader.geometry
                if (heartbeat[1:3] != previous[1:3] or previous[0] is not None and heartbeat[0] != previous[0]
                        or heartbeat[3] < previous[3] or not message.get("on", message.get("online"))
                        or grid and (abs(grid.rect[0] - self.effective["x"]) > 2
                                     or abs(grid.rect[1] - self.effective["y"]) > 2
                                     or abs(grid.pitch_x - self.effective["cellSize"]) > .25
                                     or abs(grid.pitch_y - self.effective["cellSize"]) > .25)):
                    self._position(config, protocol, window)
                    return None
                if heartbeat[3] > previous[3]:
                    self.move_deadline = self.clock() + 5
            if (previous is None or heartbeat[1:3] != previous[1:3]
                    or previous[0] is not None and heartbeat[0] != previous[0]):
                self.diagnostic["consecutive"] = 1
                self.proven = False
                self.last_advance = self.clock()
            elif heartbeat[3] > previous[3]:
                self.diagnostic["consecutive"] = min(3, self.diagnostic["consecutive"] + 1)
                self.last_advance = self.clock()
            elif heartbeat[3] < previous[3]:
                self.blocked("heartbeat-stale")
                return None
            self.last_heartbeat = heartbeat
        if self.last_advance is not None and self.clock() - self.last_advance > 5:
            self.blocked("heartbeat-stale")
            return None
        if not self.proven and self.diagnostic["consecutive"] >= 3:
            with commit_guard if commit_guard is not None else nullcontext():
                pixels.check()
                self._commit(config)
                self.image = self.reader.image
        if not self.proven:
            if self.diagnostic["consecutive"] or self.diagnostic.get("reason") != "heartbeat-stale":
                self.diagnostic.update(phase="validating", reason=None)
            return None
        # Keep only a recently verified online identity across transient pixel
        # errors. A single unverified heartbeat can never authorize relocation.
        if kind is None or kind == "pulse":
            self.move_source = (heartbeat, self.last_advance) if message.get("on", message.get("online")) else None
        return message
