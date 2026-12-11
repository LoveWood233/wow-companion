local _, ns = ...

-- The Infinite client awards these single-map dungeon objectives for a specific creature.
-- Sources: https://wuxianwow.com/achievement/62031 , /achievement/62032 and /achievement/62033.
-- MapDifficulty limits each entry to five-player versions. Encounter IDs, where matched,
-- come from the same client's DungeonEncounter list, not from a boss's position in that list.
-- Split-wing objectives do not prove a clear of the entire instance.
local goals = {
    [33]   = { creature = 4275,   encounter = 2755 },                      -- Shadowfang Keep
    [36]   = { creature = 639,    encounter = 2747, extra = { [213] = true } },
    [43]   = { creature = 3654,   encounter = 592 },                       -- Wailing Caverns
    [47]   = { creature = 4421,   encounter = 2778 },
    [48]   = { creature = 4829,   encounter = 2910 },                      -- Aku'mai, normal 5-player only
    [70]   = { creature = 2748,   encounter = 554 },
    [90]   = { creature = 7800 },                                          -- The available encounter list is for another difficulty.
    [109]  = { creature = 5709 },
    [129]  = { creature = 7358,   encounter = 2785 },
    [209]  = { creature = 7267,   encounter = 600 },
    [230]  = { creature = 9019,   encounter = 2790, extra = { [184] = true, [201] = true } },
    [289]  = { creature = 1853,   encounter = 2801, extra = { [201] = true } },
    [349]  = { creature = 12201,  encounter = 429 },
    [2959] = { creature = 246020, encounter = 3303, extra = { [201] = true } },
    [2970] = { creature = 260243, extra = { [201] = true } },
    [2974] = { creature = 247234, extra = { [201] = true } },
    [2994] = { creature = 255702, encounter = 3409, extra = { [201] = true } },
    [2998] = { creature = 260326, extra = { [201] = true } },
    [2999] = { creature = 250657, encounter = 3354, extra = { [201] = true } },
    [3001] = { creature = 261809, encounter = 3502, extra = { [201] = true } },
}

local function Goal(map, difficulty)
    local goal = goals[map]
    if goal and (difficulty == 1 or (goal.extra and goal.extra[difficulty])) then return goal end
end

function ns.JournalHasKillEvidence(map, difficulty)
    return Goal(map, difficulty) ~= nil
end

function ns.JournalCompletesEncounter(map, difficulty, encounter)
    local goal = Goal(map, difficulty)
    return goal ~= nil and type(encounter) == "number" and goal.encounter == encounter
end

function ns.JournalCompletesKill(map, difficulty, creature)
    local goal = Goal(map, difficulty)
    return goal ~= nil and type(creature) == "number" and goal.creature == creature
end
