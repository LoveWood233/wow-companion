local _, ns = ...
local Telemetry = {}
ns.Telemetry = Telemetry
local frame, textures, previous, settings
local previousBytes, renderedFrame, renderedLight
local layoutScale, layoutPixelToUI

local function PixelToUIUnit()
    if PixelUtil and type(PixelUtil.GetPixelToUIUnitFactor) == "function" then
        local factor = PixelUtil.GetPixelToUIUnitFactor()
        if type(factor) == "number" and factor > 0 and factor < math.huge then return factor end
    end
    if type(GetPhysicalScreenSize) == "function" then
        local _, height = GetPhysicalScreenSize()
        if type(height) == "number" and height > 0 and height < math.huge then return 768 / height end
    end
end

local player, outline, drag, pending, mouseEnabled
local lastFrame, moveID = nil, 0
local Paint, UpdateDrag

local function Bounded(x, y)
    local side = 64 * settings.cell
    local width, height = GetPhysicalScreenSize()
    return math.max(0, math.min(16000, width - side, math.floor(x + 0.5))),
           math.max(0, math.min(16000, height - side, math.floor(y + 0.5)))
end

local function PositionGrid()
    frame:ClearAllPoints()
    frame:SetPoint("TOPLEFT", UIParent, "TOPLEFT", settings.x, -settings.y)
end

-- Keep the four border textures outside the data pixels. Only this outline moves during a drag.
local function Preview(x, y)
    if not outline then
        outline = CreateFrame("Frame", nil, UIParent)
        outline:SetFrameStrata("TOOLTIP")
        -- An overlapping preview must not corrupt the old grid or its position announcement.
        outline:SetFrameLevel(999)
        outline:EnableMouse(false)
        for _, edge in ipairs({"TOP", "BOTTOM", "LEFT", "RIGHT"}) do
            local line = outline:CreateTexture(nil, "OVERLAY")
            line:SetColorTexture(1, 0.81, 0.37, 1)
            if edge == "TOP" or edge == "BOTTOM" then
                line:SetHeight(2)
                line:SetPoint(edge .. "LEFT")
                line:SetPoint(edge .. "RIGHT")
            else
                line:SetWidth(2)
                line:SetPoint("TOP" .. edge)
                line:SetPoint("BOTTOM" .. edge)
            end
        end
    end
    outline:SetScale(layoutPixelToUI / layoutScale)
    local side = settings.cell * 64 + 6
    outline:SetSize(side, side)
    outline:ClearAllPoints()
    outline:SetPoint("TOPLEFT", UIParent, "TOPLEFT", x - 3, 3 - y)
    outline:Show()
end

local function StopDrag()
    if drag and frame.SetPropagateKeyboardInput then frame:EnableKeyboard(false) end
    drag = nil
    if outline then outline:Hide() end
    if not pending then frame:SetScript("OnUpdate", nil) end
end

local function Blocked()
    return not settings.telemetry or not layoutScale or (InCombatLockdown and InCombatLockdown())
        or (GetCurrentKeyBoardFocus and GetCurrentKeyBoardFocus())
        or (ChatEdit_GetActiveWindow and ChatEdit_GetActiveWindow())
end

local function RefreshMouse()
    if not IsShiftKeyDown or not GetCursorPosition or not GetPhysicalScreenSize then return end
    if drag and Blocked() then StopDrag() end
    local enabled = not pending and not Blocked() and (drag ~= nil or not not IsShiftKeyDown())
    if enabled ~= mouseEnabled then
        mouseEnabled = enabled
        frame:EnableMouse(enabled)
        if not enabled and not pending and outline then outline:Hide() end
    end
end

local function Cursor()
    -- Unscaled cursor units run from bottom to top in a viewport 768 units high.
    local x, y = GetCursorPosition()
    local _, height = GetPhysicalScreenSize()
    return x / layoutPixelToUI, height - y / layoutPixelToUI
end

local function MoveFrame(x, y)
    local session, guid = player and player.session, player and player.guid
    if not ns.Protocol or not ns.Protocol.Frame or not GetTime
        or (issecretvalue and (issecretvalue(session) or issecretvalue(guid)))
        or type(session) ~= "string" or not session:match("^[%w_%-]+$") or #session > 40
        or type(guid) ~= "string" or not guid:match("^[%w_%-]+$") or #guid > 48 then return end
    moveID = moveID + 1
    return ns.Protocol.Frame(string.format(
        '{"v":1,"kind":"dock","s":"%s","g":"%s","id":%d,"ox":%d,"oy":%d,"x":%d,"y":%d,"cell":%d}',
        session, guid, moveID, settings.x, settings.y, x, y, settings.cell))
end

function Telemetry.Move(x, y)
    if not settings or not frame or pending then return false end
    StopDrag()
    if GetPhysicalScreenSize then x, y = Bounded(x, y) end
    if x == settings.x and y == settings.y then return true end
    local announcement = settings.telemetry and layoutScale and MoveFrame(x, y)
    settings.x, settings.y = x, y
    if announcement then
        -- The reader still knows only the old location. Hold a single valid frame there first.
        pending = GetTime() + 0.70
        Paint(announcement)
        Preview(x, y)
        frame:SetScript("OnUpdate", UpdateDrag)
    else
        PositionGrid()
    end
    RefreshMouse()
    return true
end

local function Track()
    local cx, cy = Cursor()
    local dx, dy = cx - drag.cx, cy - drag.cy
    if not drag.x and dx * dx + dy * dy < 16 then return end
    local x, y = Bounded(settings.x + dx, settings.y + dy)
    if drag.x ~= x or drag.y ~= y then
        drag.x, drag.y = x, y
        Preview(x, y)
    end
end

local function Release()
    if not drag then return end
    if not Blocked() then
        Track()
        if drag.x then Telemetry.Move(drag.x, drag.y); return end
    end
    StopDrag()
    RefreshMouse()
end

UpdateDrag = function()
    if pending then
        if GetTime() < pending then return end
        pending = nil
        StopDrag()
        PositionGrid()
        if lastFrame then Paint(lastFrame) end
        RefreshMouse()
    elseif drag then
        if Blocked() then StopDrag(); RefreshMouse()
        elseif IsMouseButtonDown and not IsMouseButtonDown("LeftButton") then Release()
        else Track() end
    end
end

local function SetupInput()
    frame:RegisterEvent("MODIFIER_STATE_CHANGED")
    frame:RegisterEvent("PLAYER_REGEN_DISABLED")
    frame:RegisterEvent("PLAYER_REGEN_ENABLED")
    frame:RegisterEvent("PLAYER_LEAVING_WORLD")
    frame:SetScript("OnEvent", function(_, event)
        if event == "PLAYER_REGEN_DISABLED" or event == "PLAYER_LEAVING_WORLD" then
            StopDrag()
            mouseEnabled = false
            frame:EnableMouse(false)
        else
            RefreshMouse()
        end
    end)
    frame:SetScript("OnEnter", function()
        if not drag and mouseEnabled then Preview(settings.x, settings.y) end
    end)
    frame:SetScript("OnLeave", function()
        if not drag and not pending and outline then outline:Hide() end
    end)
    frame:SetScript("OnHide", StopDrag)
    frame:SetScript("OnMouseDown", function(_, button)
        if button == "RightButton" then StopDrag(); RefreshMouse(); return end
        if button ~= "LeftButton" or drag or pending or not mouseEnabled or not IsShiftKeyDown() or Blocked() then return end
        local x, y = Cursor()
        drag = {cx = x, cy = y}
        Preview(settings.x, settings.y)
        frame:SetScript("OnUpdate", UpdateDrag)
        if frame.SetPropagateKeyboardInput then
            frame:SetPropagateKeyboardInput(true)
            frame:EnableKeyboard(true)
        end
    end)
    frame:SetScript("OnMouseUp", function(_, button)
        if button == "LeftButton" then Release() end
    end)
    if frame.SetPropagateKeyboardInput then
        frame:SetScript("OnKeyDown", function(_, key)
            if drag and key == "ESCAPE" then
                StopDrag()
                RefreshMouse()
            end
        end)
        frame:EnableKeyboard(false)
    end
    frame:EnableMouse(false)
    mouseEnabled = false
end

local function Layout()
    if not frame or not settings then return end
    if pending then
        pending = nil
        if lastFrame then Paint(lastFrame) end
    end
    StopDrag()
    local scale = UIParent:GetEffectiveScale()
    local pixelToUI = PixelToUIUnit()
    if not pixelToUI or type(scale) ~= "number" or scale <= 0 or scale >= math.huge then
        layoutScale, layoutPixelToUI = nil, nil
        frame:SetShown(false)
        return
    end
    -- UI units use a 768-high viewport. Cancelling parent scale alone still enlarges every cell by screenHeight / 768.
    -- Source: Blizzard_SharedXML/PixelUtil.lua, GetPixelToUIUnitFactor and GetNearestPixelSize.
    frame:SetScale(pixelToUI / scale)
    PositionGrid()
    local cell = settings.cell
    frame:SetSize(64 * cell, 64 * cell)
    for index = 0, 4095 do
        local texture = textures[index + 1]
        texture:ClearAllPoints()
        texture:SetPoint("TOPLEFT", frame, "TOPLEFT", (index % 64) * cell, -math.floor(index / 64) * cell)
        texture:SetSize(cell, cell)
    end
    layoutScale, layoutPixelToUI = scale, pixelToUI
    frame:SetShown(settings.telemetry)
    RefreshMouse()
end

function Telemetry.Initialize(config, state)
    settings, player = config, state
    if not frame then
        frame = CreateFrame("Frame", "WoWForeverCompanionTelemetry", UIParent)
        frame:SetFrameStrata("TOOLTIP")
        frame:SetFrameLevel(1000)
        SetupInput()
        frame:SetAlpha(1)
        frame:SetClampedToScreen(true)
        -- Blizzard's PixelUtil recommends native layout rounding for pixel-aligned regions.
        if frame.SetRoundLayoutToNearestPixel then frame:SetRoundLayoutToNearestPixel(true) end
        textures, previous, previousBytes, renderedFrame, renderedLight = {}, {}, {}, nil, nil
        for index = 1, 4096 do
            local texture = frame:CreateTexture(nil, "OVERLAY")
            if texture.SetRoundLayoutToNearestPixel then texture:SetRoundLayoutToNearestPixel(true) end
            texture:SetColorTexture(0, 0, 0, 1)
            -- UI skins can disable snapping in a global SetColorTexture hook.
            if texture.SetSnapToPixelGrid then texture:SetSnapToPixelGrid(true) end
            textures[index], previous[index] = texture, -1
        end
    end
    Layout()
end

function Telemetry.UpdateLayout() Layout() end

function Telemetry.Render(bytes)
    if not frame or not settings.telemetry or not bytes then return end
    -- Login can change UIParent after its scale event. Repair on the next heartbeat,
    -- while leaving all 4096 texture positions untouched when the scale is stable.
    if UIParent:GetEffectiveScale() ~= layoutScale or PixelToUIUnit() ~= layoutPixelToUI then Layout() end
    lastFrame = bytes
    RefreshMouse()
    if not pending then Paint(bytes) end
end

Paint = function(bytes)
    local brightness = settings.brightness
    if type(brightness) ~= "number" or brightness ~= brightness or brightness < 85 or brightness > 100 then brightness = 85 end
    local light = brightness / 100
    if bytes == renderedFrame and light == renderedLight then return end
    if light ~= renderedLight then previousBytes, previous = {}, {} end
    renderedFrame, renderedLight = bytes, light
    -- A changed byte affects only its eight pixels. Unchanged bytes need no bit decoding.
    for offset = 0, 511 do
        local byte = string.byte(bytes, offset + 1) or 0
        if previousBytes[offset + 1] ~= byte then
            previousBytes[offset + 1] = byte
            for bit = 0, 7 do
                local index = offset * 8 + bit + 1
                local value = math.floor(byte / 2 ^ (7 - bit)) % 2
                if previous[index] ~= value then
                    local texture = textures[index]
                    -- Keep alpha opaque. The dimmer light bit still exceeds the decoder's 160/255 threshold.
                    local color = value * light
                    texture:SetColorTexture(color, color, color, 1)
                    if texture.SetSnapToPixelGrid then texture:SetSnapToPixelGrid(true) end
                    previous[index] = value
                end
            end
        end
    end
end
