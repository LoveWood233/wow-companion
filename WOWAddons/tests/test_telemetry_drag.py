"""Exercise both addons in Lua 5.1. Run with python -B WOWAddons/tests/test_telemetry_drag.py."""

import binascii
import json
from pathlib import Path
from runpy import run_path
import struct
import unittest


ROOT = Path(__file__).resolve().parents[1]
MOUSE = b"""
local methods = getmetatable(UIParent).__index
local now, x, y, left, shift = 0, 24, 32, false, false
function methods:EnableMouse(value) self.mouse = value end
function methods:IsShown() return rawget(self, 'shown') ~= false end
function methods:SetShown(value)
    local changed = self:IsShown() ~= value
    self.shown = value
    local callback = self.scripts[value and 'OnShow' or 'OnHide']
    if changed and callback then callback(self) end
end
function methods:Hide() self:SetShown(false) end
function methods:Show() self:SetShown(true) end
function methods:IsMouseOver()
    return x >= self.point[4] and x < self.point[4]+self.width
        and y >= -self.point[5] and y < -self.point[5]+self.height
end
function GetTime() return now end
function GetCursorPosition()
    local scale = PixelUtil.GetPixelToUIUnitFactor()
    return x * scale, (Screen.height - y) * scale
end
function IsShiftKeyDown() return shift end
function IsMouseButtonDown(button) return button == 'LeftButton' and left end
function MissButtonUp() left = false end
function InCombatLockdown() return Model.combat end
function GetCurrentKeyBoardFocus() return Model.focus end
function Aim(px, py) x, y = px, py end
function Step(seconds)
    now = now + seconds
    for _, frame in ipairs(Frames) do
        if frame:IsShown() and frame.scripts.OnUpdate then frame.scripts.OnUpdate(frame, seconds) end
    end
end
function Shift(key, pressed)
    shift = pressed
    Fire('MODIFIER_STATE_CHANGED', key, pressed and 1 or 0)
    Step(0.02)
end
function Click(button, pressed)
    if button == 'LeftButton' then left = pressed end
    if pressed and (not Grid.mouse or not Grid:IsShown() or not Grid:IsMouseOver()) then return end
    local script = Grid.scripts[pressed and 'OnMouseDown' or 'OnMouseUp']
    if script then script(Grid, button) end
end
function ReadGrid()
    local bytes = {}
    for i = 1, 4096, 8 do
        local byte = 0
        for j = i, i+7 do
            byte = byte * 2 + (Grid.textures[j].color[1] > 0.6 and 1 or 0)
        end
        bytes[#bytes+1] = string.char(byte)
    end
    return table.concat(bytes)
end
"""


class DragCases:
    @classmethod
    def setUpClass(cls):
        # Reuse each addon's WoW mock and its test-only Lua 5.1 runtime.
        cls.root = ROOT / cls.addon
        cls.harness = run_path(str(cls.root / "tests" / "test_addon.py"))

    def setUp(self):
        self.new_runtime()
        self.lua.execute(b"NS.Telemetry.Initialize(Config)")
        self.g.Grid = self.g.Objects[self.frame]

    def new_runtime(self):
        self.lua = self.harness["LuaRuntime"](encoding=None, unpack_returned_tuples=True)
        self.lua.execute(self.harness["MOCK"] + MOUSE)
        self.g = self.lua.globals()
        self.g.Config = self.lua.eval(b"{x=8,y=8,cell=1,telemetry=true,brightness=85}")
        self.g.NS = self.lua.table()
        for file in ("Protocol.lua", "Telemetry.lua"):
            self.lua.execute((self.root / file).read_bytes(), self.addon.encode(), self.g.NS)

    def assert_position(self, x, y):
        config, point = self.g.Config, self.g.Grid[b"point"]
        self.assertEqual((config[b"x"], config[b"y"]), (x, y))
        self.assertEqual((point[4], -point[5]), (x, y))

    def start(self, key=b"LSHIFT"):
        self.g.Shift(key, True)
        self.assertTrue(self.g.Grid[b"mouse"])
        self.g.Click(b"LeftButton", True)

    def drop(self, x, y):
        self.g.Aim(x, y)
        self.g.Step(.02)
        self.g.Click(b"LeftButton", False)
        self.g.Step(1)

    def test_mouse_passes_through_without_shift_and_during_combat(self):
        self.assertFalse(self.g.Grid[b"mouse"])
        self.g.Click(b"LeftButton", True)
        self.drop(802, 540)
        self.assert_position(8, 8)
        self.g.Aim(24, 32)
        self.g.Model[b"combat"] = True
        self.g.Fire(b"PLAYER_REGEN_DISABLED")
        self.g.Shift(b"RSHIFT", True)
        self.assertFalse(self.g.Grid[b"mouse"])
        self.g.Click(b"LeftButton", True)
        self.drop(300, 90)
        self.assert_position(8, 8)

    def test_left_shift_keeps_grab_offset_and_does_not_relayout_while_dragging(self):
        first = self.g.Grid[b"textures"][1]
        initial = first[b"sizeWrites"]
        self.start()
        self.g.Aim(313, 219)
        self.g.Step(.02)
        self.assert_position(8, 8)
        self.assertEqual(first[b"sizeWrites"], initial)
        self.drop(316, 224)
        self.g.Shift(b"LSHIFT", False)
        self.assertFalse(self.g.Grid[b"mouse"])
        self.assert_position(300, 200)

    def test_addon_writes_saved_settings_and_restores_them_after_reload(self):
        def start_addon(saved=None):
            self.new_runtime()
            db = (self.addon + "DB").encode()
            if saved:
                self.g[db] = self.lua.table_from({b"settings": self.lua.table_from(saved)})
            for file in ("Money", "Equipment", "Transfer", "EquipmentCompare", "ConfirmEquip",
                         "Inventory", "ItemStorage", "Quests", "Talents", "WeaponSkills", self.addon):
                self.lua.execute((self.root / (file + ".lua")).read_bytes(), self.addon.encode(), self.g.NS)
            self.g.Fire(b"ADDON_LOADED", self.addon.encode())
            self.g.Fire(b"PLAYER_ENTERING_WORLD")
            self.g.Config = self.g[db][b"settings"]
            self.g.Grid = self.g.Objects[self.frame]

        start_addon()
        self.start()
        self.drop(278, 160)
        self.assert_position(262, 136)
        start_addon(dict(self.g.Config.items()))
        self.assert_position(262, 136)

    def test_right_shift_clamps_all_edges_after_scale_change(self):
        self.lua.execute(b"""
            Screen.width, Screen.height, UIParent.scale = 1920, 1080, 0.85
            Config.cell = 2
            NS.Telemetry.UpdateLayout()
        """)
        self.start(b"RSHIFT")
        self.drop(1919, 1079)
        self.assert_position(1920 - 128, 1080 - 128)
        self.g.Shift(b"RSHIFT", False)
        self.g.Aim(1832, 993)
        self.start()
        self.drop(0, 0)
        self.assert_position(0, 0)

    def test_cancel_on_hide_combat_right_click_escape_or_scale_change(self):
        for cancel in (b"Grid:Hide()", b"Model.combat=true; Fire('PLAYER_REGEN_DISABLED')",
                       b"Click('RightButton',true)", b"Grid.scripts.OnKeyDown(Grid,'ESCAPE')",
                       b"UIParent.scale=0.91; NS.Telemetry.UpdateLayout()"):
            with self.subTest(cancel=cancel):
                self.g.Aim(24, 32)
                self.start()
                self.g.Aim(47, 58)
                self.g.Step(.02)
                self.lua.execute(cancel)
                self.drop(560, 409)
                self.g.Shift(b"LSHIFT", False)
                self.assert_position(8, 8)
                self.assertFalse(self.g.Grid[b"mouse"])
                self.lua.execute(b"Grid:Show(); Model.combat=false; Fire('PLAYER_REGEN_ENABLED')")

    def test_typing_and_small_jitter_do_not_move_grid(self):
        self.g.Model[b"focus"] = self.lua.table()
        self.g.Shift(b"LSHIFT", True)
        self.assertFalse(self.g.Grid[b"mouse"])
        self.g.Model[b"focus"] = None
        self.g.Shift(b"LSHIFT", False)
        self.start()
        self.drop(26, 33)
        self.assert_position(8, 8)

    def test_releasing_shift_first_and_missing_mouse_up_still_finish_drag(self):
        self.start()
        self.g.Shift(b"LSHIFT", False)
        self.g.Aim(464, 192)
        self.g.MissButtonUp()
        self.g.Step(.02)
        self.assert_position(448, 168)
        self.assertFalse(self.g.Grid[b"mouse"])
        self.assertIsNone(self.g.Grid[b"scripts"][b"OnUpdate"])

    def test_known_session_announces_destination_before_changing_grid(self):
        self.lua.execute(b"""
            NS.Telemetry.Initialize(Config, {guid='Player-1-TEST', session='test-session'})
            local pulse = '{"v":1,"kind":"pulse","s":"test-session","g":"Player-1-TEST",'
                .. '"q":1,"on":true,"c":false,"d":false,"t":'
            NS.Telemetry.Render(NS.Protocol.Frame(pulse .. '1}'))
            Latest = NS.Protocol.Frame(pulse .. '2}')
        """)
        self.start()
        self.g.Aim(416, 324)
        self.g.Step(.02)
        self.g.Click(b"LeftButton", False)
        self.g.Step(.1)
        self.lua.execute(b"NS.Telemetry.Render(Latest)")
        self.assertEqual((self.g.Grid[b"point"][4], self.g.Grid[b"point"][5]), (8, -8))
        frame = self.g.ReadGrid()
        magic, size, checksum = struct.unpack("<4sHH", frame[:8])
        self.assertEqual(magic, self.magic)
        payload = frame[8:8 + size]
        self.assertEqual(checksum, binascii.crc_hqx(payload, 0xFFFF))
        self.assertEqual(json.loads(payload), {
            "kind": "dock", "v": 1, "id": 1, "s": "test-session", "g": "Player-1-TEST",
            "ox": 8, "oy": 8, "x": 400, "y": 300, "cell": 1,
        })
        self.g.Step(1)
        self.assert_position(400, 300)
        self.assertEqual(self.g.ReadGrid(), self.g.Latest)


class ForeverDragTests(DragCases, unittest.TestCase):
    addon = "WoWForeverCompanion"
    frame = b"WoWForeverCompanionTelemetry"
    magic = b"WCF1"


class RetailDragTests(DragCases, unittest.TestCase):
    addon = "WoWMapCompanion"
    frame = b"WoWCompanionTelemetry"
    magic = b"WCP1"


if __name__ == "__main__":
    unittest.main()
