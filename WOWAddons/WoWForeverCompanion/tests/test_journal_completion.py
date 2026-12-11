"""Test Infinite-only completion evidence against the Lua table shipped in the addon."""
import sys
import unittest
from pathlib import Path

ADDON = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ADDON.parent / "WoWMapCompanion" / "tests" / ".deps"))
from lupa.lua51 import LuaRuntime


class JournalCompletionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        runtime = LuaRuntime(unpack_returned_tuples=True)
        cls.addon = runtime.table()
        runtime.execute((ADDON / "JournalCompletion.lua").read_text(encoding="utf-8"), "test", cls.addon)

    def test_blackfathom_requires_the_final_objective_in_five_player_mode(self):
        self.assertTrue(self.addon.JournalCompletesEncounter(48, 1, 2910))
        self.assertTrue(self.addon.JournalCompletesKill(48, 1, 4829))
        self.assertFalse(self.addon.JournalCompletesEncounter(48, 1, 2911))
        self.assertFalse(self.addon.JournalCompletesEncounter(48, 1, 4829))
        for difficulty in (0, 198, 201):
            self.assertFalse(self.addon.JournalCompletesEncounter(48, difficulty, 2910))
            self.assertFalse(self.addon.JournalCompletesKill(48, difficulty, 4829))

    def test_difficulty_and_evidence_are_scoped_to_the_map(self):
        self.assertTrue(self.addon.JournalCompletesEncounter(2959, 201, 3303))
        self.assertFalse(self.addon.JournalCompletesEncounter(48, 201, 3303))
        self.assertFalse(self.addon.JournalCompletesEncounter(90, 1, None))
        self.assertFalse(self.addon.JournalCompletesEncounter(189, 1, 450))
