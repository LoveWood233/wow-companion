"""Journal events travel through the real Lua scheduler and WCP1/WCF1 decoder."""
import unittest

from protocol import FrameError, decode_frame, validate_archive
from state import CompanionState
from test_archive import NOW, archive
from test_bridge import snapshot
from test_macro_import import LuaRuntime, ROOT


MOCK = b"""
ns={}; clock=1700000000; day='2026-12-10'; map=63; kind='none'; capacity=5; difficulty=1; instance=48
ghost=false; slotIDs={}; names={[11]='Sword',[12]='Shield'}; db={money={account='test-account'}}
owner={guid='Player-1-TEST',online=true,session='test-session',account='test-account',level=29}
function CreateFrame()
    frame={registered={}}
    function frame:RegisterEvent(event)
        if event=='COMBAT_LOG_EVENT_UNFILTERED' then restricted=true end
        self.registered[event]=true
    end
    function frame:UnregisterEvent(event)
        if event=='COMBAT_LOG_EVENT_UNFILTERED' then restricted=true end
        self.registered[event]=nil
    end
    function frame:SetScript(_, handler) self.handler=handler end
    return frame
end
function GetTime() return clock-1700000000 end
function GetServerTime() return clock end
function date() return day end
function UnitGUID() return owner.guid end
function UnitLevel() return owner.level end
function UnitIsDeadOrGhost() return ghost end
function GetInventoryItemID(_,slot) return slotIDs[slot] end
function GetInventoryItemLink(_,slot) return names[slotIDs[slot]] and '['..names[slotIDs[slot]]..']' end
function GetInstanceInfo() return 'Instance Name',kind,difficulty,'',capacity,false,false,instance end
function CombatLogGetCurrentEventInfo() restricted=true; return clock,'UNIT_DIED',false,'s','n',0,0,creature end
C_Map={GetBestMapForUnit=function() return map end, GetMapInfo=function() return {name='Ashenvale'} end}
function event(...) ns.Journal.OnEvent(...) end
function victory(...) frame:handler(...) end
function enter(scene) kind=scene; event('PLAYER_ENTERING_WORLD') end
function die() ghost=true; event('PLAYER_DEAD'); event('PLAYER_DEAD') end
function revive() ghost=false; event('PLAYER_ALIVE') end
function equip(slot,item) slotIDs[slot]=item; event('PLAYER_EQUIPMENT_CHANGED',slot,true) end
"""


class JournalTests(unittest.TestCase):
    def runtime(self, folder):
        lua = LuaRuntime(encoding=None, unpack_returned_tuples=True)
        lua.execute(MOCK)
        files = ['Protocol.lua', 'Transfer.lua']
        if folder == 'WoWForeverCompanion':
            files.append('JournalCompletion.lua')
        for f in [*files, 'Journal.lua']:
            lua.execute((ROOT / folder / f).read_bytes(), b'test', lua.globals().ns)
        lua.execute(b'ns.Journal.Initialize(owner,db); enter("none")')
        return lua

    def wire(self, lua, protocol):
        state = CompanionState(wall_clock=lambda: lua.globals().clock)
        state.ingest(snapshot())
        lua.execute(b'ns.Journal.Tick()')
        for _ in range(1000):
            lua.execute(b'ns.Transfer.Advance()')
            frame = lua.eval(b'ns.Transfer.Current(nil)')
            if frame:
                state.ingest(decode_frame(frame, protocol))
        view = state.view()
        self.assertFalse(view.get('archiveError'))
        return view['archive']['journal']['data']['entries']

    def test_real_frames_outdoor_days_and_completed_dungeon_on_both_clients(self):
        for addon, protocol in [('WoWForeverCompanion', 'WCF1'), ('WoWMapCompanion', 'WCP1')]:
            with self.subTest(addon=addon):
                lua = self.runtime(addon)
                lua.execute(b"""
                    die(); revive(); die(); revive()
                    day='2026-12-11'; clock=clock+86400; die(); revive()
                    enter('party'); die(); enter('none'); enter('party'); revive()
                    die(); revive(); die(); revive(); die(); revive()
                    equip(16,11); victory('BOSS_KILL', 1, 'Ordinary boss')
                    assert(#db.journal.characters[owner.guid].recent==2)
                    victory('LFG_COMPLETION_REWARD'); equip(17,12)
                    enter('none'); enter('party'); die(); revive(); victory('LFG_COMPLETION_REWARD')
                    enter('none'); enter('raid'); die(); revive(); enter('none'); enter('raid')
                """)
                entries = self.wire(lua, protocol)
                self.assertEqual(sorted((e['day'],e['deaths']) for e in entries if e['kind']=='outdoor-death'),
                                 [('2026-12-10',2),('2026-12-11',1)])
                party, = [e for e in entries if e.get('instanceType')=='party']
                self.assertTrue(party['completed'])
                self.assertEqual(party['deaths'],4)
                self.assertEqual([(i['slot'],i['name']) for i in party['equipment']],[(16,'Sword'),(17,'Shield')])
                raids = [e for e in entries if e.get('instanceType')=='raid']
                self.assertEqual(len(set(e['id'] for e in raids)),2)
                self.assertEqual(sorted(e['deaths'] for e in raids),[0,1])

    def test_party_timestamp_and_level_follow_the_first_clear_through_updates_and_replay(self):
        for addon, protocol in [('WoWForeverCompanion', 'WCF1'), ('WoWMapCompanion', 'WCP1')]:
            with self.subTest(addon=addon):
                lua = self.runtime(addon)
                lua.execute(b"""
                    enter('party'); clock=clock+3600; owner.level=30
                    victory('LFG_COMPLETION_REWARD')
                """)
                clear, = self.wire(lua, protocol)
                self.assertEqual((clear['at'], clear['updatedAt'], clear['level']), (NOW + 3600, NOW + 3600, 30))
                lua.execute(b"""
                    clock=clock+10; owner.level=31; victory('LFG_COMPLETION_REWARD'); equip(16,11)
                    ns.Journal.Initialize(owner,db); enter('party')
                    enter('none'); enter('raid'); clock=clock+60; owner.level=32; equip(17,12)
                """)
                entries = self.wire(lua, protocol)
                party, = [row for row in entries if row['instanceType'] == 'party']
                raid, = [row for row in entries if row['instanceType'] == 'raid']
                self.assertEqual((party['id'], party['at'], party['level']), (clear['id'], NOW + 3600, 30))
                self.assertEqual((party['updatedAt'], party['equipment'][0]['itemID']), (NOW + 3610, 11))
                self.assertEqual((raid['at'], raid['updatedAt'], raid['level']), (NOW + 3610, NOW + 3670, 31))

    def test_forever_avoids_restricted_log_even_on_outdoor_login_and_logout(self):
        lua = self.runtime('WoWForeverCompanion')
        lua.execute(b"""
            assert(not restricted)
            enter('party')
            creature='Creature-0-1-2-3-4829-00000001'
            victory('COMBAT_LOG_EVENT_UNFILTERED')
            assert(#db.journal.characters[owner.guid].recent==0)
            event('PLAYER_LEAVING_WORLD'); enter('none'); event('PLAYER_LOGOUT')
            assert(not restricted)
        """)

    def test_forever_uses_public_completion_events_only(self):
        for evidence in [b"victory('ENCOUNTER_END',2910,'Boss',1,5,1)", b"victory('BOSS_KILL',2910,'Boss')",
                         b"victory('LFG_COMPLETION_REWARD')", b"victory('CHALLENGE_MODE_COMPLETED')"]:
            lua = self.runtime('WoWForeverCompanion')
            lua.execute(b"""
                enter('party')
                assert(frame.registered.BOSS_KILL and frame.registered.ENCOUNTER_END)
                assert(frame.registered.LFG_COMPLETION_REWARD and frame.registered.CHALLENGE_MODE_COMPLETED)
                victory('ENCOUNTER_END',2910,'Boss',1,5,0)
                victory('ENCOUNTER_END',2910,'Boss',198,10,1)
                victory('BOSS_KILL',1,'Other')
                assert(#db.journal.characters[owner.guid].recent==0)
            """)
            lua.execute(evidence)
            lua.execute(b"assert(not restricted)")
            self.assertTrue(self.wire(lua,'WCF1')[0]['completed'])

    def test_reload_and_late_replay_after_first_clear_falls_out_of_buffer(self):
        lua = self.runtime('WoWForeverCompanion')
        lua.execute(b"""
            enter('party'); die(); revive(); ns.Journal.Initialize(owner,db); enter('party')
            victory('BOSS_KILL',2910,'Boss'); equip(16,11); enter('none')
            for i=1,80 do clock=clock+1; enter('raid'); enter('none') end
            info=db.journal.characters[owner.guid]; assert(#info.recent==72)
            assert(info.firstClear['48'].deaths==1 and info.firstClear['48'].equipment[1].itemID==11)
            ns.Journal.Initialize(owner,db); enter('none')
        """)
        records = self.wire(lua,'WCF1')
        self.assertLessEqual(len(records),12)
        self.assertTrue(any(e.get('instanceType')=='party' for e in records))

    def test_party_over_five_and_unknown_scene_do_not_create_raid_or_false_clear(self):
        lua = self.runtime('WoWForeverCompanion')
        lua.execute(b"""
            capacity=10; difficulty=198; enter('party'); die(); revive(); victory('LFG_COMPLETION_REWARD')
            enter('unknown'); die(); revive()
            assert(#db.journal.characters[owner.guid].recent==0)
        """)

    def test_reject_invalid_journal_records(self):
        row = dict(id='death-2026-12-10-63', kind='outdoor-death', day='2026-12-10',
                   at=NOW,updatedAt=NOW,level=29,map=63,zone='Ashenvale',deaths=1)
        for entries in ([row,row], [row | {'deaths':0}], [row | {'at':NOW+1}], [row | {'day':'2026-02-30'}],
                        [row | {'map':0}], [row | {'id':'unsafe id'}], [row | {'updatedAt':NOW+1}]):
            with self.assertRaises(FrameError):
                validate_archive(archive('journal', {'entries':entries}))
