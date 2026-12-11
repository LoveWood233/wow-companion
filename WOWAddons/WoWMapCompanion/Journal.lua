local _, ns = ...
local Journal = {}
ns.Journal = Journal

local Public = ns.Protocol.Public
local owner, database, activeGUID, character, listener
local world, scenePending, dirty, nextSend, replayAt = false, false, false, 0, 0
local pendingSlots = {}

local function Read(fn, ...)
    if type(fn) ~= "function" then return end
    local ok, value = pcall(fn, ...)
    if ok then return Public(value) end
end

local function Integer(value, minimum, maximum)
    value = Public(value)
    if type(value) == "number" and value >= minimum and value <= maximum and value == math.floor(value) then return value end
end

local function Label(value)
    value = Public(value)
    if type(value) == "string" and value:find("%S") and not value:find("[%z\1-\31\127]") then
        return ns.Protocol.UTF8Prefix(value, 96)
    end
end

local function Scene()
    if not world or not owner.online or not owner.guid or owner.guid == "" or Read(UnitGUID, "player") ~= owner.guid then return end
    if type(GetInstanceInfo) ~= "function" then return end
    local ok, name, kind, difficulty, _, maximum, _, _, instanceID = pcall(GetInstanceInfo)
    if not ok then return end
    kind, maximum = Public(kind), Integer(maximum, 1, 1000)
    if kind == "party" then
        if not maximum then return end
        if maximum ~= 5 then kind = "other-party" end
    end
    if not Public(kind) or kind == "unknown" then return end
    if kind == "party" or kind == "raid" then
        difficulty, instanceID, name = Integer(difficulty, 0, 2147483647), Integer(instanceID, 1, 2147483647), Label(name)
        if not difficulty or not instanceID or not name then return end
    end
    if activeGUID ~= owner.guid then
        activeGUID = owner.guid
        character = database.characters[activeGUID]
        if type(character) ~= "table" then
            character = { serial = 0, recent = {}, firstClear = {}, firstOrder = {} }
            database.characters[activeGUID] = character
        end
        pendingSlots, dirty, nextSend = {}, #character.recent > 0, 0
    end
    return kind, name, difficulty, instanceID
end

local function Publish(row, timestamp)
    row.updatedAt = math.max(row.updatedAt, timestamp)
    local recent = character.recent
    for i, old in ipairs(recent) do
        if old.id == row.id then table.remove(recent, i); break end
    end
    recent[#recent + 1] = row
    if #recent > 72 then table.remove(recent, 1) end
    if row.instanceType == "party" and row.completed then
        local key = tostring(row.instanceID)
        if not character.firstClear[key] then character.firstOrder[#character.firstOrder + 1] = key end
        character.firstClear[key] = row
    end
    dirty = true
end

local function Clock() return Integer(Read(GetServerTime) or Read(time), 1, 4102444800) end

local function CanPublish(run)
    return run and (run.instanceType == "raid" or run.completed)
end

local function UpdateScene()
    local kind, name, difficulty, instanceID = Scene()
    if not kind then return end
    local run = character.run
    if kind ~= "party" and kind ~= "raid" then
        -- Releasing spirit can put the ghost outside the instance before it runs back in.
        if run and Read(UnitIsDeadOrGhost, "player") == false then
            character.run, character.slots, pendingSlots = nil, nil, {}
        end
        return kind
    end
    if run and run.instanceType == kind and run.instanceID == instanceID and run.difficultyID == difficulty then
        return kind, run
    end
    -- Each five-player dungeon contributes only its first proven clear.
    if kind == "party" and character.firstClear[tostring(instanceID)] then
        character.run, character.slots, pendingSlots = nil, nil, {}
        return kind
    end
    local timestamp = Clock()
    local level = Integer(Read(UnitLevel, "player"), 1, 255)
    if not timestamp or not level then return end
    character.serial = character.serial + 1
    run = { id = "run-" .. timestamp .. "-" .. character.serial, kind = "instance-run", at = timestamp, updatedAt = timestamp,
        level = level, map = Integer(Read(C_Map and C_Map.GetBestMapForUnit, "player"), 1, 2147483647) or 0, zone = name,
        deaths = 0, instanceID = instanceID, difficultyID = difficulty, instanceType = kind, completed = false, equipment = {} }
    character.run, character.slots, pendingSlots = run, {}, {}
    for slot = 1, 19 do character.slots[slot] = Integer(Read(GetInventoryItemID, "player", slot), 1, 2147483647) end
    if CanPublish(run) then Publish(run, timestamp) end
    return kind, run
end

local function Death()
    local kind, run = UpdateScene()
    if not kind or character.dead then return end
    local timestamp = Clock()
    if not timestamp then return end
    if run then
        character.dead = true
        run.deaths = run.deaths + 1
        if CanPublish(run) then Publish(run, timestamp) end
    elseif kind == "none" then
        local map = Integer(Read(C_Map and C_Map.GetBestMapForUnit, "player"), 1, 2147483647)
        local info = map and Read(C_Map and C_Map.GetMapInfo, map)
        local zone = type(info) == "table" and (not canaccesstable or canaccesstable(info)) and Label(info.name)
            or Label(Read(GetRealZoneText)) or Label(Read(GetZoneText))
        local level = Integer(Read(UnitLevel, "player"), 1, 255)
        local day = Read(date, "%Y-%m-%d", timestamp)
        if not map or not zone or not level or type(day) ~= "string" or not day:match("^%d%d%d%d%-%d%d%-%d%d$") then return end
        character.dead = true
        if character.day ~= day then character.day, character.outdoor = day, {} end
        local key = tostring(map)
        local row = character.outdoor[key] or { id = "death-" .. day .. "-" .. map, kind = "outdoor-death", day = day,
            at = timestamp, updatedAt = timestamp, level = level, map = map, zone = zone, deaths = 0 }
        character.outdoor[key] = row
        row.deaths = row.deaths + 1
        Publish(row, timestamp)
    end
end

local function CaptureSlot(slot)
    local run = character.run
    if not run or not character.slots then return end
    local item = Integer(Read(GetInventoryItemID, "player", slot), 1, 2147483647)
    if not item then return end
    if character.slots[slot] == item then pendingSlots[slot] = nil; return end
    local link = Read(GetInventoryItemLink, "player", slot)
    local name = Label(type(link) == "string" and link:match("%[(.-)%]")) or Label(Read(C_Item and C_Item.GetItemInfo or GetItemInfo, item))
    local timestamp = Clock()
    if not name or not timestamp then return end
    pendingSlots[slot], character.slots[slot] = nil, item
    local equipment = run.equipment
    for i, previous in ipairs(equipment) do
        if previous.slot == slot then table.remove(equipment, i); break end
    end
    equipment[#equipment + 1] = { slot = slot, itemID = item, name = name }
    if CanPublish(run) then Publish(run, timestamp) end
end

local function Completed(run)
    local timestamp = Clock()
    local level = Integer(Read(UnitLevel, "player"), 1, 255) or Integer(owner.level, 1, 255)
    if not timestamp or not level or run.completed then return end
    -- A five-player journal entry starts with the witnessed clear. Its run ID still identifies this visit.
    run.at, run.updatedAt, run.level = timestamp, timestamp, level
    run.completed = true
    Publish(run, timestamp)
end

local function SetCombatLog(enabled)
    if not listener or Journal.combatLog == enabled then return end
    Journal.combatLog = enabled
    if enabled then pcall(listener.RegisterEvent, listener, "COMBAT_LOG_EVENT_UNFILTERED")
    else pcall(listener.UnregisterEvent, listener, "COMBAT_LOG_EVENT_UNFILTERED") end
end

local function Sync()
    local kind, run = UpdateScene()
    scenePending = not kind
    SetCombatLog(not not (run and run.instanceType == "party" and not run.completed and ns.JournalHasKillEvidence and CombatLogGetCurrentEventInfo
        and ns.JournalHasKillEvidence(run.instanceID, run.difficultyID)))
    return kind, run
end

function Journal.OnEvent(event, first, second)
    if event == "PLAYER_ENTERING_WORLD" then
        world, scenePending = true, true
        Sync()
        if character and Read(UnitIsDeadOrGhost, "player") == false then character.dead = false end
    elseif event == "PLAYER_LEAVING_WORLD" or event == "PLAYER_LOGOUT" then
        world = false
        SetCombatLog(false)
    elseif not world then return
    elseif event == "ZONE_CHANGED_NEW_AREA" then Sync()
    elseif event == "PLAYER_DEAD" then Death()
    elseif event == "PLAYER_ALIVE" or event == "PLAYER_UNGHOST" then
        if character and Read(UnitIsDeadOrGhost, "player") == false then character.dead = false; Sync() end
    elseif event == "PLAYER_EQUIPMENT_CHANGED" then
        local slot = Integer(first, 1, 19)
        local _, run = UpdateScene()
        if slot and run then
            if Public(second) == false then
                pendingSlots[slot], character.slots[slot] = nil, nil
            else
                pendingSlots[slot] = 12
                CaptureSlot(slot)
            end
        end
    end
end

local function Victory(_, event, encounter, _, difficulty, _, success)
    if not world or not character or not character.run or character.run.instanceType ~= "party" or character.run.completed then return end
    if event == "COMBAT_LOG_EVENT_UNFILTERED" then
        local ok, _, action, _, _, _, _, _, guid = pcall(CombatLogGetCurrentEventInfo)
        if not ok or Public(action) ~= "UNIT_DIED" or type(Public(guid)) ~= "string" then return end
        local npc = tonumber(guid:match("^Creature%-%d+%-%d+%-%d+%-%d+%-(%d+)%-"))
        if not npc or not ns.JournalCompletesKill(character.run.instanceID, character.run.difficultyID, npc) then return end
    elseif event == "ENCOUNTER_END" or event == "BOSS_KILL" then
        if not ns.JournalCompletesEncounter or (event == "ENCOUNTER_END" and (Public(success) ~= 1 or Public(difficulty) ~= character.run.difficultyID))
            or not ns.JournalCompletesEncounter(character.run.instanceID, character.run.difficultyID, Integer(encounter, 1, 2147483647)) then return end
    elseif event ~= "LFG_COMPLETION_REWARD" and event ~= "CHALLENGE_MODE_COMPLETED" then return end
    local old = character.run
    local _, run = Sync()
    if run ~= old or not run then return end
    Completed(run)
    SetCombatLog(false)
end

function Journal.Initialize(state, db)
    owner = state
    -- The money ledger owns the stable account identity before the first player snapshot.
    local account = db.money and db.money.account
    if type(db.journal) ~= "table" or db.journal.account ~= account or type(db.journal.characters) ~= "table" then
        db.journal = { account = account, characters = {} }
    end
    database = db.journal
    activeGUID, character, world, scenePending, dirty, nextSend, replayAt = nil, nil, false, false, false, 0, 0
    listener = CreateFrame("Frame")
    for _, event in ipairs({ "LFG_COMPLETION_REWARD", "CHALLENGE_MODE_COMPLETED", "ENCOUNTER_END", "BOSS_KILL" }) do
        pcall(listener.RegisterEvent, listener, event)
    end
    listener:SetScript("OnEvent", Victory)
end

local function ReplayWindow(changed)
    local recent, order = character.recent, character.firstOrder
    local entries, seen = {}, {}
    local function Add(row)
        if row and not seen[row.id] then
            entries[#entries + 1], seen[row.id] = row, true
        end
    end
    for i = #recent, math.max(1, #recent - (changed and 9 or 1)), -1 do Add(recent[i]) end
    local total = #recent + #order
    local cursor = character.replayCursor or 0
    for _ = 1, total do
        if #entries >= 12 then break end
        cursor = cursor % total + 1
        if cursor <= #order then Add(character.firstClear[order[cursor]])
        else Add(recent[cursor - #order]) end
    end
    character.replayCursor = cursor
    return { entries = entries }
end

function Journal.Tick()
    if not world then return end
    if scenePending then Sync() end
    if not character or not owner.online or Read(UnitGUID, "player") ~= activeGUID or owner.guid ~= activeGUID then return end
    for slot, remaining in pairs(pendingSlots) do
        pendingSlots[slot] = remaining > 1 and remaining - 1 or nil
        CaptureSlot(slot)
    end
    local now = Read(GetTime)
    if type(now) ~= "number" or now < nextSend or not dirty and now < replayAt or #character.recent == 0 then return end
    -- Re-offer the bounded window after a bridge restart, without changing ordinary heartbeat frequency.
    local timestamp = Clock()
    if timestamp and ns.Transfer.SetArchive(owner, "journal", timestamp, ns.Transfer.ArchiveDataJSON(ReplayWindow(dirty))) then
        dirty, nextSend, replayAt = false, now + 8, now + 600
    end
end
