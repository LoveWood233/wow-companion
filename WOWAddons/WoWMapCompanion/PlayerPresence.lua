local _, ns = ...
local Presence = {}
ns.PlayerPresence = Presence
local Public = ns.Protocol.Public

local function Read(fn, ...)
    if type(fn) ~= "function" then return nil, false end
    local ok, value = pcall(fn, ...)
    if not ok or (issecretvalue and issecretvalue(value)) then return nil, false end
    return Public(value), true
end

local function Campfire()
    local api = C_UnitAuras and C_UnitAuras.GetAuraDataByIndex
    local uncertain = false
    for index = 1, 255 do
        local aura, readable = Read(api, "player", index, "HELPFUL")
        if not readable then return end
        if aura == nil then
            if not uncertain then return false end
            return
        end
        if type(aura) ~= "table" or (canaccesstable and Read(canaccesstable, aura) ~= true) then return end
        local id = Public(aura.spellId)
        -- Cozy Fire is the player's helpful aura, not the campfire casting spell or a world object.
        -- Infinite client record: https://wuxianwow.com/id/spell:7353
        if id == 7353 then return true end
        if type(id) ~= "number" or id < 1 or id > 2147483647 or id ~= math.floor(id) then uncertain = true end
    end
end

function Presence.Capture()
    local afk = Read(UnitIsAFK, "player")
    if type(afk) ~= "boolean" then afk = nil end
    return afk, Campfire()
end
