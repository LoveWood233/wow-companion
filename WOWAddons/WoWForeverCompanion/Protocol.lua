-- WCF1: fixed 512-byte frame, 8-byte header and up to 504 UTF-8 JSON bytes.
-- Independent of game/UI APIs for cross-language tests.
local _, ns = ...
local Protocol = {}
ns.Protocol = Protocol
-- Camelot's given name and surname each allow 12 characters, separated by a space.
Protocol.MAX_NAME_BYTES = 12 * 4 * 2 + 1
local keys = { "v", "session", "loginId", "combatEnds", "seq", "tick", "guid", "name", "realm", "level", "class", "faction", "race", "spec", "map", "instanceType", "instanceID", "px", "py", "zone", "combat", "dead", "online", "account", "moneyEpoch", "copper", "earned", "spent", "afk", "campfire" }
local limits = { session = 40, guid = 48, name = Protocol.MAX_NAME_BYTES, realm = 48, class = 20, zone = 96 }

local function Public(value)
    if issecretvalue and issecretvalue(value) then return nil end
    return value
end
Protocol.Public = Public

-- Login identity and event count travel together, or remain unavailable.
function Protocol.LoginProgress(loginId, combatEnds)
    loginId, combatEnds = Public(loginId), Public(combatEnds)
    if type(loginId) ~= "string" or #loginId < 1 or #loginId > 40 or not string.match(loginId, "^[A-Za-z0-9_-]+$")
        or type(combatEnds) ~= "number" or combatEnds ~= combatEnds or combatEnds < 0
        or combatEnds > 2147483647 or combatEnds ~= math.floor(combatEnds) then return end
    return loginId, combatEnds
end

local instanceTypes = { none = true, party = true, raid = true, pvp = true, arena = true, scenario = true, unknown = true }

function Protocol.InstanceType(value)
    value = Public(value)
    if type(value) == "string" and instanceTypes[value] then return value end
    return "unknown"
end

function Protocol.InstanceID(value)
    value = Public(value)
    if type(value) ~= "number" or value ~= value or value < 1 or value > 2147483647 or value ~= math.floor(value) then return nil end
    return value
end

local function Coordinate(value)
    value = Public(value)
    if type(value) ~= "number" or value ~= value or value < 0 or value > 10000 or value ~= math.floor(value) then return nil end
    return value
end

function Protocol.Faction(value)
    value = Public(value)
    if value == "Alliance" or value == "Horde" or value == "Neutral" then return value end
end

function Protocol.Race(value)
    value = Public(value)
    if type(value) ~= "string" then return nil end
    value = string.gsub(value, "|c%x%x%x%x%x%x%x%x", "")
    value = string.gsub(value, "|r", "")
    value = string.gsub(value, "[%z\1-\31\127]", "")
    value = string.gsub(value, "\194[\128-\159]", "")
    -- A partial race name has no reliable meaning; unavailable or oversized is unknown.
    if #value > 48 or string.match(value, "^%s*$") then return nil end
    return value
end

function Protocol.UTF8Prefix(value, maxBytes)
    value = Public(value)
    if type(value) ~= "string" then return "" end
    if #value <= maxBytes then return value end
    local length = maxBytes
    while length > 0 do
        local nextByte = string.byte(value, length + 1)
        if not nextByte or nextByte < 128 or nextByte >= 192 then break end
        length = length - 1
    end
    return string.sub(value, 1, length)
end

local function Escape(value)
    return '"' .. string.gsub(value, '[%z\1-\31\\"]', function(char)
        if char == '"' then return '\\"' end
        if char == '\\' then return '\\\\' end
        return string.format("\\u%04x", string.byte(char))
    end) .. '"'
end

function Protocol.JSON(snapshot, omitPosition)
    local items = {}
    local includeScene = Public(snapshot.instanceType) ~= nil
    local includeLogin = Public(snapshot.loginId) ~= nil and Public(snapshot.combatEnds) ~= nil
    for _, key in ipairs(keys) do
        local value = Public(snapshot[key])
        local kind, encoded = type(value)
        if kind == "string" then encoded = Escape(value)
        elseif kind == "boolean" then encoded = value and "true" or "false"
        elseif kind == "number" and value == value and value ~= math.huge and value ~= -math.huge then encoded = string.format("%.0f", value)
        else encoded = "null" end
        if (includeScene or (key ~= "instanceType" and key ~= "instanceID"))
            and (includeLogin or (key ~= "loginId" and key ~= "combatEnds"))
            and ((key ~= "afk" and key ~= "campfire") or (Public(snapshot.online) == true and kind == "boolean"))
            and (not omitPosition or (key ~= "px" and key ~= "py")) then
            items[#items + 1] = Escape(key) .. ":" .. encoded
        end
    end
    return "{" .. table.concat(items, ",") .. "}"
end

local function XOR(a, b)
    local result, bitValue = 0, 1
    for _ = 1, 16 do
        if a % 2 ~= b % 2 then result = result + bitValue end
        a, b, bitValue = math.floor(a / 2), math.floor(b / 2), bitValue * 2
    end
    return result
end

function Protocol.CRC16(payload)
    local crc = 65535
    for index = 1, #payload do
        crc = XOR(crc, string.byte(payload, index) * 256)
        for _ = 1, 8 do
            if crc >= 32768 then crc = XOR((crc * 2) % 65536, 4129)
            else crc = (crc * 2) % 65536 end
        end
    end
    return crc
end

function Protocol.Frame(payload)
    if type(payload) ~= "string" or #payload > 504 then return nil end
    local crc = Protocol.CRC16(payload)
    local header = "WCF1" .. string.char(#payload % 256, math.floor(#payload / 256), crc % 256, math.floor(crc / 256))
    return header .. payload .. string.rep(string.char(0), 504 - #payload)
end

-- A separate small frame keeps life counters out of the character snapshot budget.
function Protocol.EncodeLife(snapshot)
    local login, count = Protocol.LoginProgress(snapshot.loginId, snapshot.combatEnds)
    local session, guid, tick = Public(snapshot.session), Public(snapshot.guid), Public(snapshot.tick)
    if Public(snapshot.online) ~= true or not login
        or type(session) ~= "string" or #session < 1 or #session > 40 or not string.match(session, "^[A-Za-z0-9_-]+$")
        or type(guid) ~= "string" or #guid < 1 or #guid > 48 or not string.match(guid, "^[A-Za-z0-9_-]+$")
        or type(tick) ~= "number" or tick ~= tick or tick < 0 or tick > 2147483647 or tick ~= math.floor(tick) then return end
    local payload = '{"v":1,"kind":"life","s":' .. Escape(session) .. ',"g":' .. Escape(guid)
        .. ',"l":' .. Escape(login) .. ',"c":' .. string.format("%.0f", count) .. ',"t":' .. string.format("%.0f", tick) .. '}'
    return Protocol.Frame(payload), payload
end

function Protocol.Snapshot(snapshot)
    local clean = {}
    for _, key in ipairs(keys) do
        local value = Public(snapshot[key])
        if limits[key] then value = Protocol.UTF8Prefix(value, limits[key]) end
        if key == "faction" then value = Protocol.Faction(value) end
        if key == "race" then value = Protocol.Race(value) end
        clean[key] = value
    end
    -- New screen snapshots use the life frame. The bridge still reads older inline producers.
    clean.loginId, clean.combatEnds = nil, nil
    clean.instanceType, clean.instanceID = Protocol.InstanceType(clean.instanceType), Protocol.InstanceID(clean.instanceID)
    if clean.online ~= true then clean.instanceType = "unknown" end
    if clean.instanceType == "none" or clean.instanceType == "unknown" then clean.instanceID = nil end
    -- Position is one atomic pair on the observed map, never a retained last-known point.
    clean.px, clean.py = Coordinate(clean.px), Coordinate(clean.py)
    if clean.px == nil or clean.py == nil or clean.online ~= true or type(clean.map) ~= "number"
        or clean.map ~= clean.map or clean.map < 1 or clean.map > 10000000 or clean.map ~= math.floor(clean.map) then
        clean.px, clean.py = nil, nil
    end
    for _, key in ipairs({ "afk", "campfire" }) do
        if clean.online ~= true or type(clean[key]) ~= "boolean" then clean[key] = nil end
    end
    local payload = Protocol.JSON(clean)
    -- Presence also travels in every pulse and cannot displace the full login identity.
    if #payload > 504 and (clean.afk ~= nil or clean.campfire ~= nil) then
        clean.afk, clean.campfire = nil, nil
        payload = Protocol.JSON(clean)
    end
    -- Preserve the full character name ahead of other display labels and optional observations.
    for _, key in ipairs({ "zone", "realm" }) do
        while #payload > 504 and #clean[key] > 0 do
            clean[key] = Protocol.UTF8Prefix(clean[key], math.max(0, #clean[key] - 8))
            payload = Protocol.JSON(clean)
        end
    end
    -- Optional scene metadata cannot displace required identity or financial observations.
    if #payload > 504 then
        clean.instanceType, clean.instanceID = nil, nil
        payload = Protocol.JSON(clean)
    end
    if #payload > 504 and clean.race ~= nil then
        clean.race = nil
        payload = Protocol.JSON(clean)
    end
    if #payload > 504 then
        local withoutPosition = Protocol.JSON(clean, true)
        if #withoutPosition <= 504 then
            clean.px, clean.py = nil, nil
            payload = withoutPosition
        end
    end
    -- An extreme combination of large identity and money fields can still require a shorter name.
    while #payload > 504 and #clean.name > 0 do
        clean.name = Protocol.UTF8Prefix(clean.name, #clean.name - 1)
        payload = Protocol.JSON(clean)
    end
    if #payload > 504 or clean.name == "" then return nil, "snapshot exceeds 504 bytes or has no character name" end
    return payload, clean
end

function Protocol.Encode(snapshot)
    local payload, clean = Protocol.Snapshot(snapshot)
    if not payload then return nil, clean end
    return Protocol.Frame(payload), payload, clean
end

-- After login bootstrap the carrier publishes control flags and recent activity only.
function Protocol.EncodePulse(snapshot, position, health, warning)
    local session, guid = snapshot.session, snapshot.guid
    if session == "" or guid == "" then return nil end
    local payload = '{"v":1,"kind":"pulse","s":' .. Escape(session) .. ',"g":' .. Escape(guid)
        .. ',"q":' .. snapshot.seq .. ',"t":' .. snapshot.tick
        .. ',"on":' .. tostring(snapshot.online) .. ',"c":' .. tostring(snapshot.combat)
        .. ',"d":' .. tostring(snapshot.dead)
    if snapshot.lowFrequency then payload = payload .. ',"lf":true' end
    if Public(snapshot.online) == true then
        for _, field in ipairs({ { "afk", "a" }, { "campfire", "f" } }) do
            local value = Public(snapshot[field[1]])
            if type(value) == "boolean" then payload = payload .. ',"' .. field[2] .. '":' .. tostring(value) end
        end
    end
    if health then
        payload = payload .. ',"h":{"id":' .. health.id .. ',"percent":' .. health.percent .. '}'
    end
    if warning then
        payload = payload .. ',"w":{"id":' .. warning.id .. ',"map":' .. warning.map
            .. ',"level":' .. warning.level .. ',"min":' .. warning.min .. '}'
    end
    if position then
        local px, py = Coordinate(position.px), Coordinate(position.py)
        if not px or not py or position.map == 0 then px, py = nil, nil end
        local zone = Protocol.UTF8Prefix(position.zone, 64)
        local prefix = ',"p":{"map":' .. position.map .. ',"zone":'
        local suffix = ',"instanceType":' .. Escape(position.instanceType) .. ',"instanceID":' .. tostring(position.instanceID or "null")
            .. ',"px":' .. tostring(px or "null") .. ',"py":' .. tostring(py or "null") .. '}'
        local escaped = Escape(zone)
        local excess = #payload + #prefix + #escaped + #suffix + 1 - 504
        if excess > 0 then
            escaped = Escape(Protocol.UTF8Prefix(zone, math.max(0, #zone - excess)))
        end
        payload = payload .. prefix .. escaped .. suffix
    end
    return Protocol.Frame(payload .. '}')
end

function Protocol.Bit(frame, index)
    local byte = string.byte(frame, math.floor(index / 8) + 1) or 0
    return math.floor(byte / (2 ^ (7 - index % 8))) % 2
end

function Protocol.SelfTest()
    if Protocol.CRC16("123456789") ~= 10673 then return false, "CRC16 check failed" end
    if Protocol.UTF8Prefix("中文", 4) ~= "中" then return false, "UTF-8 check failed" end
    local frame = Protocol.Encode({ v = 3, session = "test", seq = 1, tick = 1, guid = "test", name = "测试", realm = "测试", level = 30, class = "MAGE", faction = "Alliance", race = "人类", spec = 64, map = 84, zone = "暴风城", combat = false, dead = false, online = true, account = "test-account", moneyEpoch = "test-epoch", copper = 12345, earned = 0, spent = 0 })
    if not frame or #frame ~= 512 or string.sub(frame, 1, 4) ~= "WCF1" then return false, "frame check failed" end
    return true, "WCF1 / CRC16 / UTF-8"
end
