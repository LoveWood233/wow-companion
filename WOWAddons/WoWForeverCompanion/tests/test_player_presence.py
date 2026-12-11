"""Verify current public AFK and Cozy Fire observations through the actual Lua carrier."""
import json
import struct
import unittest

from test_addon import LuaRuntime, MOCK, ROOT


class PlayerPresenceTests(unittest.TestCase):
    def setUp(self):
        self.lua = LuaRuntime(encoding=None, unpack_returned_tuples=True)
        self.lua.execute(MOCK)
        self.lua.execute(b'''
function GetBuildInfo() return "1.60.1", "build", "date", 16001 end
Presence={afk=false,auras={}}
function UnitIsAFK(unit) assert(unit=="player"); if Presence.afkError then error("unavailable") end; return Presence.afk end
C_UnitAuras={GetAuraDataByIndex=function(unit,index,filter)
 assert(unit=="player" and filter=="HELPFUL")
 if Presence.auraError then error("unavailable") end
 return Presence.auras[index]
end}
''')
        self.ns = self.lua.table()
        for line in (ROOT / (ROOT.name + '.toc')).read_text('utf-8-sig').splitlines():
            if line.strip().endswith('.lua'):
                self.lua.execute((ROOT / line.strip()).read_bytes(), ROOT.name.encode(), self.ns)
        self.g = self.lua.globals()
        self.g.Fire(b'ADDON_LOADED', ROOT.name.encode())
        self.g.Fire(b'PLAYER_ENTERING_WORLD', True, False)

    def snapshot(self):
        return json.loads(self.g[(ROOT.name + 'DB').encode()][b'snapshotJSON'])

    def carrier(self, lua=None):
        globals = self.g if lua is None else lua.globals()
        textures = globals.Objects[(b'WoWForeverCompanionTelemetry' if ROOT.name == 'WoWForeverCompanion' else b'WoWCompanionTelemetry')][b'textures']
        values = bytearray()
        for index in range(512):
            value = 0
            for bit in range(8):
                color = textures[index * 8 + bit + 1][b'color'][1]
                value = value * 2 + (1 if color > .4 else 0)
            values.append(value)
        length = struct.unpack('<H', values[4:6])[0]
        return json.loads(values[8:8 + length])

    def test_presence_events_publish_immediately_and_removals_send_false(self):
        self.lua.execute(b'Presence.afk=true; Presence.auras={{spellId=7353}}; Fire("PLAYER_FLAGS_CHANGED","player")')
        value = self.snapshot()
        self.assertTrue(value['afk'])
        self.assertTrue(value['campfire'])
        pulse = self.carrier()
        self.assertEqual(pulse['kind'], 'pulse')
        self.assertTrue(pulse['a'])
        self.assertTrue(pulse['f'])
        self.lua.execute(b'Presence.afk=false; Presence.auras={}; Fire("UNIT_AURA","player")')
        self.assertFalse(self.snapshot()['afk'])
        self.assertFalse(self.snapshot()['campfire'])
        pulse = self.carrier()
        self.assertFalse(pulse['a'])
        self.assertFalse(pulse['f'])

    def test_other_units_do_not_trigger_a_player_capture(self):
        before = self.snapshot()['seq']
        self.lua.execute(b'Presence.afk=true; Fire("PLAYER_FLAGS_CHANGED","party1"); Fire("UNIT_AURA","target")')
        self.assertEqual(self.snapshot()['seq'], before)
        self.assertFalse(self.snapshot()['afk'])

    def test_unrelated_aura_events_do_not_resample_character_or_location(self):
        self.lua.execute(b'''Reads=0
local money=GetMoney
GetMoney=function() Reads=Reads+1; return money() end
Fire("UNIT_AURA","player")
Fire("PLAYER_FLAGS_CHANGED","player")
''')
        self.assertEqual(self.g.Reads, 0)

    def test_class_waits_for_a_verified_token_after_switching_character_then_bootstraps_without_reload(self):
        self.lua.execute(b'Model.guid="Player-2"; Model.class=Secret; Fire("PLAYER_ENTERING_WORLD",true,false)')
        self.assertEqual(self.snapshot()['class'], '')
        self.lua.execute(b'Model.class="PRIEST"; Heartbeat()')
        self.assertEqual(self.snapshot()['class'], 'PRIEST')
        for _ in range(20):
            profile = self.carrier()
            if 'class' in profile:
                break
            self.g.Tickers[2][b'callback']()
        self.assertEqual(profile['guid'], 'Player-2')
        self.assertEqual(profile['class'], 'PRIEST')
        self.lua.execute(b'Model.class=Secret; Fire("ZONE_CHANGED")')
        self.assertEqual(self.snapshot()['class'], 'PRIEST')

    def test_first_login_cannot_freeze_an_empty_class_into_the_transport_bootstrap(self):
        lua = LuaRuntime(encoding=None, unpack_returned_tuples=True)
        lua.execute(MOCK)
        lua.execute(b'function GetBuildInfo() return "1.60.1","build","date",16001 end; Model.class=Secret')
        ns = lua.table()
        for line in (ROOT / (ROOT.name + '.toc')).read_text('utf-8-sig').splitlines():
            if line.strip().endswith('.lua'):
                lua.execute((ROOT / line.strip()).read_bytes(), ROOT.name.encode(), ns)
        lua.globals().Fire(b'ADDON_LOADED', ROOT.name.encode())
        lua.globals().Fire(b'PLAYER_ENTERING_WORLD', True, False)
        lua.execute(b'Model.class="HUNTER"; Heartbeat()')
        db = lua.globals()[(ROOT.name + 'DB').encode()]
        self.assertEqual(json.loads(db[b'snapshotJSON'])['class'], 'HUNTER')
        for _ in range(20):
            profile = self.carrier(lua)
            if 'class' in profile:
                break
            lua.globals().Tickers[2][b'callback']()
        self.assertEqual(profile['class'], 'HUNTER')

    def test_unknown_flags_and_incomplete_aura_lists_clear_the_previous_observation(self):
        self.lua.execute(b'Presence.afk=true; Presence.auras={{spellId=7353}}; Fire("UNIT_AURA","player")')
        self.lua.execute(b'Presence.afk=Secret; Presence.auras={{spellId=Secret}}; Fire("UNIT_AURA","player")')
        self.assertNotIn('afk', self.snapshot())
        self.assertNotIn('campfire', self.snapshot())
        pulse = self.carrier()
        self.assertNotIn('a', pulse)
        self.assertNotIn('f', pulse)
        self.lua.execute(b'Presence.afkError=true; Presence.auraError=true; Fire("PLAYER_FLAGS_CHANGED","player")')
        self.assertNotIn('afk', self.snapshot())
        self.assertNotIn('campfire', self.snapshot())

    def test_only_the_actual_helpful_aura_counts_and_restricted_tables_stay_unknown(self):
        self.lua.execute(b'Presence.auras={{spellId=818}}; Fire("UNIT_AURA","player")')
        self.assertFalse(self.snapshot()['campfire'])
        self.lua.execute(b'Presence.auras={Secret}; Fire("UNIT_AURA","player")')
        self.assertNotIn('campfire', self.snapshot())
        self.lua.execute(b'Presence.auras={{spellId=1}}; function canaccesstable() return false end; Fire("UNIT_AURA","player")')
        self.assertNotIn('campfire', self.snapshot())

    def test_logout_and_unavailable_player_identity_cannot_retain_presence(self):
        self.lua.execute(b'Presence.afk=true; Presence.auras={{spellId=7353}}; Fire("UNIT_AURA","player"); Fire("PLAYER_LEAVING_WORLD")')
        self.assertNotIn('afk', self.snapshot())
        self.assertNotIn('campfire', self.snapshot())
        self.lua.execute(b'Model.guid="Player-2"; Presence.afk=false; Presence.auras={}; Fire("PLAYER_ENTERING_WORLD",true,false)')
        self.assertFalse(self.snapshot()['afk'])
        self.assertFalse(self.snapshot()['campfire'])
        self.lua.execute(b'Model.guid=Secret; Presence.afk=true; Presence.auras={{spellId=7353}}; Fire("UNIT_AURA","player")')
        self.assertNotIn('afk', self.snapshot())
        self.assertNotIn('campfire', self.snapshot())

    def test_maximum_pulse_stays_bounded_with_both_flags_scene_health_and_warning(self):
        source = self.g[(ROOT.name + 'DB').encode()][b'snapshot']
        source[b'session'], source[b'guid'] = b's' * 40, b'g' * 48
        source[b'seq'], source[b'tick'] = 2147483647, 2147483647
        source[b'afk'], source[b'campfire'], source[b'lowFrequency'] = True, False, True
        position = self.lua.table_from({b'map': 10000000, b'zone': b'"' * 64, b'instanceType': b'scenario', b'instanceID': 2147483647, b'px': 10000, b'py': 10000})
        health = self.lua.table_from({b'id': 2147483647, b'percent': 19})
        warning = self.lua.table_from({b'id': 2147483647, b'map': 10000000, b'level': 255, b'min': 255})
        frame = self.ns[b'Protocol'][b'EncodePulse'](source, position, health, warning)
        self.assertEqual(len(frame), 512)
        size = struct.unpack('<H', frame[4:6])[0]
        self.assertLessEqual(size, 504)
        payload = json.loads(frame[8:8 + size])
        self.assertTrue(payload['a'])
        self.assertFalse(payload['f'])


if __name__ == '__main__':
    unittest.main()
