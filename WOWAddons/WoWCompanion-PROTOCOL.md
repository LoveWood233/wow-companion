# WoW Companion: WCP1 / WCF1 frames, snapshot version 3

## Login captures and activity frames

Both game addons send v3 character metadata during the first 12 one-second ticks after a valid profile becomes available. Retail 2.28.0 and Infinite 1.24.0 then send the current validated profile in one state slot every 12 ticks, leaving another state slot for activity. The first equipment loadout, carried counts, and carried storage captures use their existing fragment formats. Incomplete carried item details may be refined during the initial scan. A map loading screen pauses pending fragments. Re-entering the world within the same session resumes them. Reloading the addon or logging back in starts a new capture.

After the login burst, ordinary screen frames carry this compact heartbeat:

```json
{"v":1,"kind":"pulse","s":"session","g":"Player-1-A","q":12,"t":40,"on":true,"c":true,"d":false}
```

- `s` and `g` bind the heartbeat to the saved profile for this game window. `q` and `t` track the state sequence and heartbeat tick. `on`, `c` and `d` report online, combat and death state.
- Optional booleans `a` (away from keyboard) and `f` (campfire buff) describe the current player. Login frames use the full names `afk` and `campfire` for these fields when space permits. An omitted key means the sender has no observation to report for that flag. The bridge exposes readable flags as `snapshot.afk` and `snapshot.campfire` for the current live screen session. A new pulse supersedes both prior observations. The character's class comes from the matched login profile.
- `p` carries a new map or instance with `map`, `zone`, `instanceType`, `instanceID` and the paired `px` and `py` values. The location repeats for up to eight ticks. Coordinates describe the arrival sample.
- `h` carries `id` and integer `percent` for the first readable positive health below 20% in each combat. It expires after eight ticks or when that combat ends or the character dies. Unavailable or restricted values produce no alert. [无限图鉴 wuxianwow.com · UnitHealth](https://wuxianwow.com/api/?q=UnitHealth#api)
- `w` carries `{id,map,level,min}` when a living player enters a known Forever outdoor region below its suggested minimum. `level` is the live game observation at arrival. The bridge emits one `level_gate` event per observation ID with `playerLevel` and `minimumLevel`. Region ranges use [the OpenMap hover data](docs/wow-forever-map-level-ranges.md).
- `{v:1,kind:"loot",s,g,id,item,name,n,category}` carries the ID, optional name and positive quantity of a new acquisition. Repeated frames use the same observation ID. The carried inventory baseline excludes bank withdrawals from pickup alerts.
- Retail 2.29.0 and Infinite 1.25.0 set `category` to `material`, `quest`, `equipment` or `other`. The bridge exposes it as `lootCategory`. Older frames omit it and remain in the log. Only selected materials and quest items can trigger generic pickup alerts.
- Equipment alerts require a same-slot `upgrade` assessment. The desktop matches the acquisition or offer by game, session, character and acquisition ID. The game handles manual confirmation independently.

The character, gear, and bag records continue to update in memory for the game's SavedVariables flush on reload, logout, or exit. For a compact-heartbeat session, the HTTP snapshot includes `profileObservedAt` in Unix milliseconds. Only a fresh full observation advances this time. A bridge that starts after the login burst without a matching profile exposes `needsProfile` until a fresh profile arrives. Update both the game addon and the bridge for automatic recovery. The grid and byte limits stay the same, and the bridge still accepts older v3 producers.

Windows automatic capture reports `window-minimized`, `window-occluded`, `grid-unreadable` or `grid-invalid` according to window state, sampled obstruction and frame validation. After a capture gap the bridge checks advancing heartbeats and establishes a new baseline silently for the same physical window, session and character.

## Character archives and six-minute updates

Both addons establish a login baseline and check money, XP, carried item counts, quest logs, visible reputations, saved instance locks and the calendar every six minutes. A check queues only changed content. The calendar uses the existing today and tomorrow reminder window, including eligible personal events. Lockouts use the server's saved-instance observation and retain stable absolute reset times across countdown reads.

Talents use the existing trait snapshot. Professions record known recipes from locally readable profession data, achievements record character-earned IDs, and exploration records public observations on visited maps. These collections, dated bank captures and talents are stored per character. A closed bank uses its previous capture. A profession panel may need to be opened so the client exposes its recipes. Missing and partial observations carry their scope instead of implying zero progress.

New compact heartbeats include optional `lf: true`. The bridge holds accepted snapshots across a map load for the same physical client, session and character. Receipt does not refresh the connection heartbeat. The last capture date remains available between checks. Zone changes, low health, death and acquisition still share the existing real-time transport slots.

`inv`, `qlog`, `traits` and `store` keep their payload formats. The new stream uses `{v:1,kind:"archive",s,g,id,p,n,d}` with 240 raw bytes per Base64 part and up to 1,024 parts. It assembles `{v:1,session,guid,id,observedAt,section,data}` before publishing the changed section. Sections are `progress`, `reputation`, `lockouts`, `schedule`, `professions`, `achievements`, `exploration` and `journal`. Money uses integer copper encoded as decimal strings. The HTTP status exposes `archive` by section, and `schedule` also populates the existing `calendar` field for first-login notices.

The latest `inv`, `archive.progress` and `archive.schedule` revisions can repeat in spare slots after a 12-second interval. They retain their original IDs and observation times. The paired `life` counters continue every two seconds. Calendar data can include `nextWeeklyResetAt` in Unix seconds and `serverUtcOffsetMinutes` in minutes east of UTC. Either field may be absent independently.

### Character journal (introduced in Infinite 1.23.0, Retail and bridge 2.27.0)

The optional `archive.journal` section carries `data.entries` with up to 12 distinct records per batch. Each record has a stable `id`, `kind`, `at`, `updatedAt`, `level`, `map`, `zone` and cumulative `deaths`. All times use Unix seconds.

- An `outdoor-death` includes the local calendar `day` in YYYY-MM-DD form. The desktop groups these records by character, day and map.
- An `instance-run` includes `instanceID`, `instanceType`, `difficultyID`, `completed` and `equipment`. Each equipment entry gives the slot, item ID and name of the last recorded replacement in that slot.
- A five-player `party` record needs completion evidence. Its time and level describe the first confirmed clear. The desktop keeps one first clear per character and instance ID.
- A `raid` record uses the time and level at entry. The desktop keeps one record per visit ID and accepts updates throughout the visit.

The addon retains each first clear and the 72 most recent records in SavedVariables. It batches changes at least eight seconds apart. While idle, it rotates saved records through the existing transport every ten minutes. The desktop updates cumulative facts in place. Receiving the same record again does not award another interaction.

Infinite also accepts verified final-boss kills in supported five-player modes. The encounter mapping is in [JournalCompletion.lua](WoWForeverCompanion/JournalCompletion.lua). The game data comes from [无限图鉴 wuxianwow.com](https://wuxianwow.com/achievement/62031).

## Weapon proficiency (Retail 2.26.0 / Infinite 1.22.0)

`WeaponSkills.lua` captures learned weapon skill lines through public client APIs.
Infinite uses `C_SkillInfo.GetSkillLineInfoByID`, without changing skill-panel headers or reading localized chat messages.
Retail publishes `unsupported` because it does not expose numeric weapon-skill progression.
Unavailable or restricted observations never become zero-valued skills.

Each learned skill uses one 512-byte frame. The 504-byte payload limit and 64×64 grid remain unchanged.

```json
{"v":1,"kind":"wskill","s":"session","g":"Player-1-A","id":1,"p":1,"n":1,"t":1700000000,"status":"available","entry":{"skillLineID":43,"name":"Swords","rank":123,"maxRank":300,"modifier":5,"temporary":0}}
```

- `s` and `g` bind every part to the current transport session and character GUID.
- `id` is a positive, session-local revision. `p` is the one-based part number. `n` is at most 32.
- `t` is the capture time in Unix seconds. All parts in one revision share the same metadata.
- `status` is `available`, `unsupported`, or `unavailable`.
- An empty snapshot uses `p=n=1` and `entry=null`. A non-available snapshot must be empty.
- `skillLineID` is a positive integer. `name` is at most 64 UTF-8 bytes without control characters.
- `rank` and `maxRank` are integers from 0 through 65535, with `rank<=maxRank`.
- `modifier` and `temporary` are signed integers from -65535 through 65535.
  They retain the API's permanent and temporary bonuses separately. Consumers must not derive missing ranks from level or equipment.

The receiver publishes a revision only after all its parts pass validation and skill IDs are unique.
Partial or conflicting revisions cannot overwrite a complete snapshot. Pending storage is bounded.
Replayed parts do not renew freshness. Observations expire after 120 seconds and cannot describe another character or session.

The bridge exposes the assembled record as the optional `snapshot.weaponSkills` field:
`{v,id,session,guid,observedAt,status,entries}`. Main character snapshots remain v3.
The desktop validates this field and only uses current, matching observations in conversation context.
No new database, settings page or automatic proficiency announcement is introduced.

Client API source: [无限图鉴 wuxianwow.com](https://wuxianwow.com/api/?q=C_SkillInfo.GetSkillLineInfoByID#api).
The Infinite weapon skill list follows its exported [Blizzard SkillsFrame.lua](https://github.com/reckhou/WoWBlzCode/blob/main/Forever/BlizzardInterfaceCode/Interface/AddOns/Blizzard_UIPanels_Game/Camelot/SkillsFrame.lua).
These sources describe APIs. Live-client behavior still requires in-game verification.

## Life progress transport (2.23.0)

Retail 2.23.0 and Forever 1.19.0 send a separate small frame. New character snapshots omit the inline login pair.
The existing WCP1/WCF1 grid, 512-byte frame and 504-byte payload limit stay unchanged.

```json
{"v":1,"kind":"life","s":"transport-session","g":"Player-1-A","l":"game-login","c":5,"t":120}
```

The exact fields are `v`, `kind`, `s`, `g`, `l`, `c`, and `t`.
Version is integer 1. Session and login IDs contain 1–40 ASCII letters, digits, underscores or hyphens.
GUID uses the same alphabet with a 48-byte maximum. Count and tick are integers from zero through 2147483647.

`l` identifies the real game login. `/reload` restores it from SavedVariables for the same GUID.
`c` counts observed combat-entry/combat-exit transitions. Bridge polling never manufactures counts from sampled combat flags.
Unknown login event flags leave the capability unknown. First installation during a running login requires one actual relog.

One of the existing macro data opportunities carries life progress every two seconds.
Snapshot phases remain at 250-millisecond alternation, with the existing one-second business heartbeat.
Macro status uses the other macro opportunities. Calendar and buff slots keep their existing schedule.
Fresh comparisons retain priority over ordinary equipment and background streams in their available data slots.
A saturated comparison stream still receives at least 15 slots in the synthetic twelve-second scheduling test.

The bridge requires a fresh, online, non-demo base snapshot with matching transport session and GUID.
It merges accepted life data into the public snapshot as `loginId` and `combatEnds`.
Life never changes base freshness, `lastSeen`, connection status or the event cursor.
Life expires after five seconds. Duplicate or older ticks never extend freshness.
Accepted ticks increase strictly. Counts never decrease within the same login.
Life tick must lie between base tick minus five and base tick plus one.
An unexpected login change inside one transport identity revokes the pair rather than mixing sessions.

Offline, paused, stale, capture-error and demo observations expose no life pair.
Revocation retains sequence watermarks, so a repeated frame cannot restore expired progress.
A changed account, transport session or GUID starts a separate life identity.
Older supported v3 producers can still carry the atomic inline pair.
After a session adopts life frames, expiry never falls back to an old inline pair.

Tests render actual addon Lua into 4096 black/white textures, build a 64×64 BGRA capture, and decode it through Python.
Both games pass eighteen synthetic Chinese identity/economy combinations with life progress available in every case.
Character payloads exactly match their no-pair baseline. Existing label-budget limits remain, without further reductions for life data.
These are simulated client API and transport tests. They are not live Retail or Infinite client verification.

## Full carried and bank item storage (2.24.0, container v2)

Retail 2.24.0 and Infinite 1.20.0 publish container v2 through the separate `kind=store` stream introduced in 2.20.0.
Main snapshots remain v3. The fragment format and 64×64 screen grid remain unchanged.
Each fragment uses `{v:1,kind:"store",s,g,id,p,n,d}` with 240 raw bytes per Base64 chunk.
One container has at most 200 slots, 2 MiB of JSON and 8739 fragments.
The receiver retains two pending revisions with a ten-hour absolute deadline. Duplicates do not extend that deadline.

A container body has these exact fields:

`v`, `id`, `session`, `guid`, `observedAt`, `scope`, `container`, `capacity`, `complete`, `cached`, `slots`.

`scope` is `bags`, `bank` or `account-bank`. `container` is the public container ID, not a guessed bank tab number.
`slots` lists every slot in order, with `slot`, `state`, `quantity`, and `item`.
`state` is `occupied`, `empty` or `unknown`. Empty and unknown entries require zero quantity and a null item.
Occupied entries require positive quantity and bounded instance-item fields.
Container v1 retains the original sixteen item fields. Container v2 adds nullable `classID` and `subclassID`, each 0 through 255.
The IDs come from the public instant-item API. Missing IDs remain null; localized names do not determine classification.
An empty `equipLoc` identifies a publicly reported non-equipment location. Other missing labels remain null.
Storage accepts materials without relaxing validation for worn equipment.
`complete` describes slot enumeration. Individual detail flags still identify missing attributes, tooltips or cropped text.
`cached=true` retains a dated bank capture from SavedVariables, not a new live bank observation.

Only publicly viewable bank types and purchased tabs are scanned. Closed or unavailable banks never publish an empty replacement.
Changed bank containers create revisions while the bank is available. Carried containers use the login capture policy above. In-flight revisions finish before their coalesced successor, with fair container rotation.
Frames are encoded lazily and receive a retry in background capacity. Existing heartbeat and fresh equipment-comparison priorities remain intact.

The frequent status response adds `itemStorageRevision` and `itemStorageError` without including full item bodies.
`GET /api/item-storage?after=N` returns `{instanceId,cursor,record,hasMore}`, with at most one changed container.
Electron main persists verified pages in `userData/wow-companion-items.sqlite`, using the built-in `node:sqlite` module.
Container and slot identities include game, account, scope, container, and character GUID.
Account-bank containers use an empty owner GUID, so different observing characters do not duplicate the same account bank.
Container updates and their bridge cursor commit together. Failed writes roll back both and allow the same page to be retried.
Only a complete enumeration clears known empty slots or removes slots beyond a smaller capacity.
Partial empty or unknown slots preserve previous items with their original timestamps and an uncertainty flag.
Cached bank records remain dated observations. They do not replace newer live captures.

Class IDs 2 and 4 with an equipment location identify equipment.
Classes 3, 5, 7, 9, and 19 identify profession-related records.
Classes 0, 1, and 8 identify product candidates, not proven crafting results.
The profession query includes both profession records and these candidates; a separate candidate filter is also available.
Every query row reports `craftingOrigin:"unknown"`. Item names and class IDs cannot establish how a particular instance was obtained.
V1 records and missing class evidence keep the unknown category. Other readable items remain stored outside these filters.

Queries bind all SQL values and return at most 100 rows. The renderer cannot choose a database path or submit SQL.
Backups serialize validated logical container and slot rows in a database transaction, never SQLite binary bytes as UTF-8.
Restore replaces the logical rows atomically and resets bridge cursors. Unknown schemas and damaged databases are not overwritten.
The existing `inv` stream remains the separate aggregated carried-material count contract.
See [item-storage ownership and persistence](../wow-companion/docs/ai/adr/wow-item-storage.md) for archive fields and evaluation limits.

The addon publishes a bounded snapshot through a visible black-and-white grid. The desktop bridge reads the grid without accessing game process memory.

## Scene observations (2.14.0)

Retail addon 2.14.0 and Forever addon 1.11.0 publish scene observations in v3 snapshots. Bridge 2.14.0 validates them.

| Field | Contract |
| --- | --- |
| `instanceType` | Optional `none`, `party`, `raid`, `pvp`, `arena`, `scenario`, or `unknown` |
| `instanceID` | Optional JSON `null` or an integer from 1 through 2147483647 |

`none` identifies a public outdoor observation. Missing fields and `unknown` do not identify an outdoor scene.
A positive ID requires `party`, `raid`, `pvp`, `arena`, or `scenario`.
The ID identifies the instance map, not the player's unique lockout or run. It differs from the UI `map` ID.

The addon uses the second and eighth public results of `GetInstanceInfo`. Outdoor continent IDs are not exported as instance IDs.
If full information is unavailable, consistent public `IsInInstance` results can supply a type without an ID.
Unavailable, invalid, and secret results clear the previous scene. Offline observations use `unknown` and `null`.
The one-second sample and existing zone/world events refresh these observations.

These fields are optional observations in the supported v3 contract. Their absence is permanent supported policy.
Normal new-addon frames contain both fields. The grid remains 64 by 64 pixels, with a 504-byte payload limit.
Display labels first shrink under the existing budget policy. If required fields still exceed the budget, both scene fields are omitted together.
The existing whole-race omission rule applies next. Required identity and financial counters are never truncated.
This capacity rule never retains an instance ID without its observed type.

The bridge clears scene metadata in stale or paused current views. Historical event snapshots retain their original observations.
A scene change updates the current snapshot. It does not add a second zone event for an unchanged UI map.
The desktop uses fresh snapshot observations to detect arrival and suppress floor-only changes inside one instance.

API definitions: [Blizzard InstanceDocumentation](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_APIDocumentationGenerated/InstanceDocumentation.lua).

## Current map coordinates (2.12.0)

Retail addon 2.12.0 and Forever addon 1.9.0 add `px` and `py` to character snapshots. Bridge 2.12.0 reads these fields.

This is an additive part of the supported v3 contract. The frame stays 512 bytes, and the payload stays within 504 bytes.

| Field | Contract |
| --- | --- |
| `px`, `py` | Paired integers from 0 through 10000, or paired JSON `null` |
| `map` | The UI map ID that defines these coordinates |

Each integer represents a map fraction multiplied by 10000. For example, `px:1234, py:5678` means map coordinates `12.34, 56.78`.

Both fields absent is also a valid v3 snapshot with unknown coordinates. A single missing field or mixed numeric/null pair is invalid.

The addon reads the player's best map and public `C_Map.GetPlayerMapPosition` result. It samples movement on the existing one-second heartbeat.

Unavailable, restricted, invalid, offline, and map-zero observations clear both values. The addon does not reuse coordinates from another map.

The bridge validates the pair before publication. Offline and map-zero observations publish unknown coordinates.

The status endpoint also clears coordinates when the displayed observation becomes stale. Historical event facts retain their original observations.

The desktop displays coordinates only for a fresh, live, online screen observation without capture errors. Unknown coordinates stay unknown in chat.

These are map coordinates. They do not establish world-space distance, elevation, a walkable route, or precise capture time.

Coordinate changes advance the snapshot sequence. They do not create proactive companion events or change idle interaction rules.

The grid remains 64 by 64 pixels at the default cell size. Display labels still shrink before required numeric data is discarded.

API definitions: [Blizzard MapDocumentation](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_APIDocumentationGenerated/MapDocumentation.lua) and [Vector2DMixin](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_SharedXML/Vector2D.lua).

## Compact grid (2.11.1)

Retail addon 2.10.1 and Forever addon 1.7.1 use one physical pixel per bit by default. The complete frame occupies 64 by 64 pixels.

The first updated addon load changes the stored cell size to one. Position and telemetry settings remain unchanged.

A migration marker preserves later user choices, including larger cells. The `compact` addon command selects one-pixel cells again.

Bridge 2.11.1 also uses one-pixel cells by default. It can detect the compact grid near a configured larger-cell origin.

This detection does not change the stored calibration. CRC, frame validation, and gray-pixel rejection still apply.

Frame bytes, field bounds, fragment scheduling, and heartbeat rules do not change.

## Current equipped inventory (2.11.0)

Retail addon 2.10.0 and Forever addon 1.7.0 publish a separate full equipment snapshot. The desktop requires bridge 2.11 or later.

Login, a real equipment acquisition, and an equipment change request a fresh collection. A manual acquisition comparison does not fabricate an acquisition.

The addon reads all slots from 1 through 19. It retries public item data loads for a bounded period.

Each slot has one state. `equipped` contains an item. `empty` and `unknown` contain JSON `null`.

Only a public negative item-existence result establishes an empty slot. A restricted read remains unknown.

The snapshot body contains these exact fields:

| Field | Contract |
| --- | --- |
| `v` | Integer `1` |
| `id` | Positive session-local equipment revision, independent of acquisition IDs |
| `session`, `guid` | Current character session and GUID, matching the fragment headers |
| `observedAt` | Observation time in Unix seconds. Zero means unavailable |
| `reason` | `login`, `equipment_acquired`, `equipment_changed`, or `refresh` |
| `slots` | Exactly 19 ordered, unique entries for slots 1 through 19 |

Each slot contains `slot`, `state`, and `item`. An equipped item contains these exact fields:

`itemID`, `itemGUID`, `link`, `name`, `type`, `subtype`, `equipLoc`, `quality`, `itemLevel`, `requiredLevel`,
`stats`, `tooltip`, `infoComplete`, `statsComplete`, `tooltipComplete`, and `truncated`.

The instance link preserves the observed item variant. Public statistics and tooltip lines describe that instance, not character-wide totals.

Items retain the acquisition codec's bounds: 32 statistics, 48 tooltip lines, 256 UTF-8 bytes per line, and 8192 JSON bytes per item.

Each snapshot has a 196608-byte body limit. Cropped details set the truncation flag and clear the affected completeness flag.

The fragment envelope is `{v:1,kind:"gear",s,g,id,p,n,d}`. It uses 240-byte raw chunks with canonical Base64, like acquisition fragments.

A snapshot uses at most 820 fragments. The decoder allows 1200 seconds for assembly and retains at most two pending revisions.

The receiver matches session, GUID, revision, fragment count, and complete body identity. It rejects conflicting or stale revisions.

CRC, JSON validation, and field validation apply before publication. The receiver replaces all 19 slots together after successful assembly.

Equipment frames do not advance the character heartbeat. Character changes, session changes, and demo transitions clear the bridge's current equipment.

Fresh comparisons and equipment offers retain transmission priority. The full snapshot receives background capacity before old acquisition and comparison replays.

The HTTP status adds required fields `equipmentLoadout` and `equipmentLoadoutError`. Both use JSON `null` when no value exists.

The desktop saves snapshots by game profile, local account identifier, and character GUID. This store is separate from the ten-entry acquisition history.

Chat labels saved equipment with observation time and freshness. Unknown slots remain unknown. Set tooltip descriptions do not establish active set bonuses.

Equipment snapshots do not request a proactive chat response. Existing acquisition offers continue to control equipment suggestions.

## Frame

- Grid: 64 columns by 64 rows, in row-major order.
- Default cell size: 1 physical pixel in both game profiles. Default screen position: x=8, y=8 for a game on the primary display.
- Each cell stores one bit. Black is 0. White is 1. Bytes use most-significant bit first.
- Frame size: 512 bytes. The decoder rejects incomplete frames and invalid checksums.

| Offset | Bytes | Meaning |
| --- | --- | --- |
| 0 | 4 | ASCII `WCP1` for Retail, `WCF1` for Forever |
| 4 | 2 | UTF-8 JSON payload length, unsigned little-endian |
| 6 | 2 | CRC16-CCITT of payload, unsigned little-endian |
| 8 | 0–504 | JSON payload, followed by zero padding |

CRC uses initial value `0xffff` and polynomial `0x1021`. Python reference: `binascii.crc_hqx(payload, 0xffff)`.

## Snapshot

```json
{"v":3,"session":"example-session","seq":2,"tick":9,"guid":"Player-example","name":"示例角色","realm":"示例服务器","level":30,"class":"MAGE","faction":"Alliance","race":"人类","spec":64,"map":84,"zone":"暴风城","combat":false,"dead":false,"online":true,"account":"local-example","moneyEpoch":"segment-example","copper":12345,"earned":1000,"spent":250}
```

This example is synthetic. Production frames contain the current character's available data.

- `session` changes on UI reload or a new character session.
- `seq` increases when business state changes.
- `tick` changes once per second, including when the character stands still.
- `guid`, `session`, and the data source isolate each baseline.
- `level` uses the new level supplied by `PLAYER_LEVEL_UP`.
- `class` is the English class token. `spec` and `map` are numeric IDs.
- `zone` is the localized map or zone name.
- `combat`, `dead`, and `online` describe available player state.
- The addon filters secret values before comparison, encoding, or display.
- Text is bounded and truncated at UTF-8 boundaries when required.
- On WCF1, `name` carries the character's given name and surname in the client's display order, separated by a space. The decoder accepts up to 97 UTF-8 bytes. The encoder reduces other labels and optional observations first when a full name needs extra space. `realm` comes from `GetRealmName()`.

All three components require snapshot version 3. Update the addon, bridge, and 魔兽陪伴精灵 together.
Both games use the same layout and snapshot fields. Frame magic identifies the game. Decoders reject the other game’s magic.

## Faction and race (2.7.0)

Both keys are required. An unavailable, restricted, or invalid source value becomes JSON `null`.

| Field | Values and source |
| --- | --- |
| `faction` | `Alliance`, `Horde`, `Neutral`, or `null`. The first return value of `UnitFactionGroup("player")`. |
| `race` | Localized race name from the first return value of `UnitRace("player")`, or `null`. Maximum 48 UTF-8 bytes. |

Consumers reject other faction tokens, non-string race values, control characters, and race names over the byte limit.
Faction is never inferred from race, class, or character name. This also covers races that can join different factions.
Unknown values replace the previous values. A character change cannot retain the previous character's faction or race.

The grid stays 64 × 64. Encoding first shortens the existing display labels to fit the 504-byte payload.
If the payload still does not fit, the complete race value becomes `null`. A partial race name is never transmitted.
Identifiers, gold counters, and faction are preserved exactly. If that minimum payload exceeds 504 bytes, encoding fails instead of corrupting data.
The unrefreshed frame then ages out through the existing heartbeat rules. Extreme combinations of maximum-length identifiers can reach this limit.

魔兽陪伴精灵 displays both fields and includes them in live chat context and event facts.
Event wording follows the active character card, including user-requested fictional faction banter. It does not override mute, cooldown, or combat quiet settings.
The local Sylvanas card permits occasional Horde death banter such as “部落都是废物。” This is an example, not a fixed response.
The model must use the event's actual faction and race, and treat unknown values as unknown.

API definitions: [Retail UnitDocumentation](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_APIDocumentationGenerated/UnitDocumentation.lua) and [Forever UnitDocumentation](https://github.com/Gethe/wow-ui-source/blob/forever/Interface/AddOns/Blizzard_APIDocumentationGenerated/UnitDocumentation.lua).

## Desktop level history (2.8.0)

This desktop feature uses existing snapshot v3 fields. Retail addon 2.7.0, Forever addon 1.4.0, and bridge 2.7.0 remain unchanged.
No new screen field, frame type, or HTTP endpoint is required.

The 魔兽陪伴精灵 main process stores level observations by game profile, local account identifier, and character GUID.
Only valid, live, online screen observations without capture errors enter this history. Demo data does not enter the history.
Each record contains the previous level, observed level, local receipt time, observation source, duration, and duration basis.
Timestamps use `Date.now()` as Unix milliseconds. The settings page displays local dates and times.
Receipt timestamps include the existing capture and polling delay. They are not server-issued achievement timestamps.

The first observation establishes a baseline. It cannot recover earlier level changes.
Consecutive observed upgrades produce a complete duration for one level. That duration is the difference between their receipt timestamps.
Offline periods, character switches, and 魔兽陪伴精灵 downtime between those observations remain part of the duration.
An unchanged level after reconnection preserves the known start time for the next observed upgrade.

The first upgrade after a baseline only measures time since that baseline. The display marks this duration as partial.
If reconnection reveals a changed level, the record marks a gap. Its timestamp records discovery, not the unknown upgrade time.
A jump across multiple levels does not create invented intermediate records or evenly divided durations.
Decreases and clock changes cannot produce negative or complete level durations from invalid intervals.
The history retains all recorded changes. It does not use the ten-record equipment limit.

Retail saves `wow-companion-level-history-v1.json` in the 魔兽陪伴精灵 user data directory.
Forever saves `wow-companion-forever-level-history-v1.json` in the same directory.
Each profile owns its file, and each account and GUID owns separate records within that file.
Atomic replacement protects completed saves. Invalid files remain untouched, and the settings page displays the storage error.
魔兽陪伴精灵 flushes pending writes during normal exit. Saved records remain available while the game is offline.

This feature makes no model requests and adds no speech trigger. Reminder preferences and notification cooldowns retain their existing behavior.

## Equipment comparison observations (2.25.0, comparison v2)

Retail addon 2.25.0 and Infinite addon 1.21.0 publish comparison body v2. Snapshot v3, equipment acquisitions and the 64×64 frame remain unchanged.
Update the addon, bridge and desktop together. Live v1 comparisons do not provide the required producer conclusion.
Saved comparison v1 remains a supported manual-review archive input. The desktop does not recreate a decision for it.

A `cmp` fragment uses the existing 512-byte frame and 504-byte payload limit:

```json
{"v":1,"kind":"cmp","s":"session","g":"Player-1","id":1,"p":1,"n":2,"d":"base64"}
```

Parts carry at most 240 decoded bytes. A comparison contains at most 4096 bytes across at most 18 parts.
The bridge isolates comparison reassembly, errors, deduplication, and byte budgets from equipment observations.
A comparison never refreshes the character heartbeat. Session and character changes clear the live comparison cache.

The comparison body has these required fields:

| Field | Meaning |
| --- | --- |
| `v`, `id`, `session`, `guid` | Body version 2 and the matching equipment acquisition identity. |
| `class`, `spec`, `primary` | Observed class and specialization. Primary stat is 1 for strength, 2 for agility, 4 for intellect, or 0 for unknown. |
| `observedAt` | Original game observation time in Unix seconds. Zero means unknown. |
| `slot` | Target equipment slot, or 0 when no target is available. |
| `usable`, `specMatch` | Observed usability and specialization match. An unavailable specialization match is `null`. |
| `current`, `candidate` | Equipment attributes at comparison time. `current=null` accompanies an unavailable target slot. |
| `assessment` | Addon-owned `verdict` (`upgrade`, `not_upgrade`, `review`) and the matching reason code. |
| `deltas` | At most 64 unique `{key,before,after}` entries bound to the observed item stats. The addon selects active-primary facts. |

Each item contains `itemID`, `name`, `itemLevel`, `equipLoc`, `type`, `subtype`, `stats`, `complex`, and `complete`.
Item labels use at most 128 UTF-8 bytes. Stats retain at most 32 unique keys and finite values.
An empty slot uses `itemID=0`, `itemLevel=-1`, and an empty stats array.
Unknown or restricted item values cannot prove an upgrade. Oversized comparisons are rejected without truncating the evidence.

The API exposes `equipmentComparisons` and `equipmentComparisonError`. It retains the ten latest live comparison records.
The addon evaluates item quality. The bridge and desktop validate the envelope and differences without recalculating upgrade rules.
The desktop stores ten comparison observations per game in separate user-data files:
`wow-companion-equipment-comparisons-v1.json` and `wow-companion-forever-equipment-comparisons-v1.json`.
Acquisition ID, character GUID, session, and account correlate a saved comparison with an equipment history entry.
These records describe equipment at observation time. They are not a continuously updated snapshot of all equipped slots.

### Decision rules

An upgrade or an explicit primary-stat tradeoff can enter the game confirmation queue.
The desktop displays the supplied recommendation without a second confirmation choice.
The candidate must be usable, match the active specialization, and have complete comparison data.
A comparable item keeps the equipment type and slot layout. Recognized quantitative stats for the active specialization cannot decrease, and at least one must increase.
Only the active primary stat participates. Other specialization primary stats do not contribute.
Item level cannot decrease. A higher item level alone does not prove an upgrade. Equal item levels can still qualify through better stats.
An available empty slot can qualify. Unknown data, complex effects, sets, sockets and enchantments require manual review.
A higher item level and active primary stat with only secondary-stat losses can offer a review that explains the tradeoff.
Items that do not suit the specialization, or have only stat losses, do not trigger an upgrade question.
The implementation does not translate a stat difference into a claimed damage or healing percentage.

The desktop also requires a matching, live, unexpired game offer. Character, session, class, specialization, slot, and both item identities must agree.
A missing comparison never falls back to item level alone. Spec changes, stale capture, and changed offers cancel the question.
The game repeats its comparison and slot checks when the player clicks the confirmation.
Only the game confirmation button can start dressing. The desktop sends no dressing command or simulated input.
A spoken desktop notice remains visible for three seconds after playback. Without speech, its notice text remains for three seconds.

API definitions: [Retail item APIs](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_APIDocumentationGenerated/ItemDocumentation.lua), [Retail specialization APIs](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_APIDocumentationGenerated/SpecializationInfoDocumentation.lua), and the corresponding [Forever item](https://github.com/Gethe/wow-ui-source/blob/forever/Interface/AddOns/Blizzard_APIDocumentationGenerated/ItemDocumentation.lua) and [specialization](https://github.com/Gethe/wow-ui-source/blob/forever/Interface/AddOns/Blizzard_APIDocumentationGenerated/SpecializationInfoDocumentation.lua) definitions.

## Gold counters

All source amounts use integer copper. One gold equals 10,000 copper. One silver equals 100 copper.

| Field | Meaning |
| --- | --- |
| `account` | Persistent local account identifier matching `[A-Za-z0-9_-]{1,40}`. It contains no Battle.net login information. |
| `moneyEpoch` | Persistent character counter segment matching `[A-Za-z0-9_-]{1,40}`. Reloads retain the segment. |
| `copper` | Current character wallet, or `null` while unavailable. |
| `earned` | Cumulative wallet increases observed by the addon in this segment. |
| `spent` | Cumulative wallet decreases observed by the addon in this segment. |

Numeric amounts range from 0 through 9,007,199,254,740,991. The addon creates a segment for a new or invalid character record, and starts another segment on counter overflow.
The addon samples `GetMoney()` on `PLAYER_MONEY`. The first sample sets the balance baseline without counting existing gold as income.
Each subsequent change updates one counter. Gains and losses between screen captures remain separate.
After a reload or unavailable value, a fresh balance baseline prevents invented transactions across the gap.

魔兽陪伴精灵 imports these cumulative counters only from live, online screen snapshots without a capture error.
Account, character GUID, and counter segment identify each record. Repeated frames and session changes do not add the counters again.
For the same segment, lower counters are rejected. Retired segments cannot replace a newer segment.
Restoring an older SavedVariables file can lower these counters. Both source counters must catch up before that character resumes ledger updates.
Desktop totals use exact integers and cross IPC as decimal copper strings. Gold, silver, and copper formatting happens at display time.

The account identifier belongs to the account-wide SavedVariables file. It does not identify a Battle.net account independently of that file.
Characters that share this file share the account group. 魔兽陪伴精灵 stores an optional display name for each group.
Clearing this file creates a new identity. Copying it across unrelated accounts also copies that identity.

Totals describe wallet flows, including mail, trades, repairs, purchases, and bank transfers.
They exclude separate warband and guild bank balances. Account balance sums the last known wallets of observed characters.
It is not a simultaneous measurement of every character. Transfers between owned characters appear as both inflow and outflow.
The protocol carries no transaction category or transaction timestamp. It cannot reconstruct activity that the addon did not observe.

## Freshness and events

The bridge rejects bad magic, version, length, JSON shape, and CRC. A repeated frame does not refresh its heartbeat timestamp.

A heartbeat older than five seconds marks the source stale. Stale data remains visible as historical state. It cannot trigger live notifications.

The first valid snapshot establishes a baseline. A new character, session, data source, or recovery after a gap establishes a new baseline.

The bridge derives changes from successive valid snapshots. This protocol does not provide a lossless queue of every game event.
Gold counters preserve observed cumulative flows during capture gaps. They do not preserve individual transaction times or descriptions.

The 魔兽陪伴精灵 integration consumes bridge events once. It applies reminder preferences, combat quiet mode, and cooldown before requesting a character reaction.

## HTTP boundary

Retail binds to `127.0.0.1:18765`. Forever binds to `127.0.0.1:18766`. Each game uses a separate process. The 魔兽陪伴精灵 main process calls its local HTTP API. 魔兽陪伴精灵 main-to-renderer messages use Eventa.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Service health |
| GET | `/api/status` | Status, snapshot, recent events, and capture settings |
| GET | `/api/events?after=0` | Events after a cursor |
| GET | `/api/frame.bmp` | Capture preview |
| POST | `/api/config` | Capture rectangle, cell size, polling interval, and pause state |
| POST | `/api/demo` | Explicitly enable or disable synthetic events |

Browser origins are restricted to local development and the 魔兽陪伴精灵 app. Write requests require JSON and an accepted origin when an Origin header is present.

## SavedVariables

`WoWMapCompanionDB` (Retail) and `WoWForeverCompanionDB` (Forever) preserve settings, the last snapshot, the local account identifier, and character gold counters.
WoW writes this data on reload or logout. It is not the real-time transport.
An abrupt game exit before saving can lose recent source counters.

魔兽陪伴精灵 stores its account ledger in its local user data directory. Atomic file replacement protects completed saves.
An invalid ledger file is preserved. 魔兽陪伴精灵 reports the error and stops ingestion instead of overwriting it.
Demo observations never enter the ledger.

## Capture conditions

The grid must be visible and fully captured. Window position, monitor arrangement, UI scale, display scaling, HDR, and overlays can affect capture.

Calibrate the bridge coordinates against the visible grid. Keep the game in windowed or borderless mode during initial setup.

The bridge reports waiting or stale when capture fails. Demo mode always uses a separate label and baseline.

## Game profiles (2.3.0)

`--game retail|forever` selects a fixed protocol, default port, and default capture configuration file.
Retail retains `bridge-config.json`. Forever uses `bridge-config-forever.json` and defaults to cell size 1.
HTTP health and status responses include `game` and `protocol`. Capture updates cannot change the game.

魔兽陪伴精灵 uses explicit game keys in IPC requests. Each game owns its settings, client, runtime, event cursor, notification policy, and ledger.
Retail retains its original files. Forever uses `wow-companion-forever-v1.json` and `wow-companion-forever-gold-v1.json` in 魔兽陪伴精灵 user data.
Both profiles share the configured model and voice providers. Forever starts disabled until the user enables it.
Matching account IDs and character GUIDs across games never merge their ledgers.

Forever addon 1.0.0 targets the published 1.60.x / Interface 16001 baseline.
An unsupported client reports an error without publishing telemetry. Encoding self-tests do not certify client compatibility.
No Forever client was available for this delivery. API compatibility and capture need verification after client download.

## Equipment extension (2.4.0)

The grid size and frame magic stay unchanged. Each frame contains either the supported v3 snapshot or one equipment fragment.
The addon alternates status and equipment frames. Each frame stays visible for one second. Capture uses a 250–500 ms interval.
Equipment frames do not refresh the status heartbeat. The decoder requires a current, online screen snapshot from the same character and session.

```json
{"v":1,"kind":"eq","s":"session","g":"Player-example","id":1,"p":1,"n":2,"d":"base64 bytes"}
```

`s` and `g` use ASCII letters, digits, underscores, and hyphens. Their limits are 40 and 48 bytes.
`id` ranges from 1 through 2,147,483,647. `p` is a one-based part number. `n` ranges from 1 through 35.
Each nonfinal part contains 240 raw bytes. The final part contains 1–240 bytes. Base64 wraps those bytes inside JSON.
The complete UTF-8 JSON body is at most 8,192 bytes. A fragment can split a UTF-8 character between its bytes.
The decoder joins raw bytes before UTF-8 decoding. Each frame retains its original CRC16 check.

| Complete record field | Meaning |
| --- | --- |
| `v`, `id`, `session`, `guid` | Version 1 and identity. The identity must match the fragment envelope. |
| `source`, `observedAt`, `quantity` | `bag_added`, game server time in seconds, and newly observed quantity. |
| `itemID`, `itemGUID`, `link` | Item ID, optional instance GUID, and exact instance hyperlink. |
| `name`, `type`, `subtype`, `equipLoc` | Public item metadata, or null when unavailable. |
| `quality`, `itemLevel`, `requiredLevel` | Public numeric metadata, or null when unavailable. |
| `stats` | Up to 32 `{key,value}` entries from the public stats API. |
| `tooltip` | Up to 48 public tooltip lines, at most 256 UTF-8 bytes per line. |
| `infoComplete`, `statsComplete`, `tooltipComplete` | Whether each source supplied all readable values within the local limits. |
| `truncated` | Whether the addon removed content to obey limits. |

The hyperlink limit is 1,024 UTF-8 bytes. Other text fields allow 128 bytes. Stat keys allow 64 bytes.
Missing metadata stays null. Empty stats do not prove that an item has no bonuses.
Tooltip text includes displayed affixes, enchants, sockets, effects, and set descriptions when the client supplies them.
A set description does not prove that its effect is active. This extension does not calculate damage, proc chance, or equipment upgrades.

The addon records newly observed equipment in carried bags. Initial inventory and equipped items form the baseline.
Bag sorting and equip changes do not create new records. A bank withdrawal, mail, trade, or purchase can create a bag addition.
The record does not identify a loot source. A GUID supplies instance identity. Without a GUID, link counts use conservative deduplication.
Initial loading, restricted fields, rapid item removal, capture gaps, or a full queue can prevent a record.

The addon retains at most six recent records for ten minutes in the current session.
Without swap results, first transmission takes roughly two seconds per fragment, plus queue and item-loading time.
Swap result frames can extend a 35-fragment transmission from about 70 seconds to about 94 seconds.
Concurrent offer and swap frames extend the upper bound to about 140 seconds, before queueing or retransmission.
Repeated frames allow recovery from missed captures. There is no acknowledgment channel or lossless delivery guarantee.
The bridge bounds incomplete records by count, length, and timeout. Conflicting fragments cannot replace a valid record.
Pausing, capture changes, character changes, and demo switches clear equipment assembly state.

HTTP status adds `equipment`, an array of at most ten complete records, and `equipmentError` for independent equipment diagnostics.
Older bridge releases without these fields remain a supported status-only source. They cannot decode equipment frames.
Update the addon, bridge, and 魔兽陪伴精灵 together before equipment use.
魔兽陪伴精灵 shows recent records and includes bounded equipment data in chat context. It treats all item text as untrusted observations.
Equipment does not trigger an automatic spoken notification. Demo data never enters the real equipment list or gold ledger.

## Confirmed equipment swaps (2.5.0)

The addon asks the player inside the game. Only the acceptance button starts an equipment action.
Desktop chat, voice replies, and screen frames cannot accept an equipment proposal. The pixel transport remains game-to-desktop.
Macro import uses a separate desktop input workflow described below. It cannot accept an equipment proposal.
The addon checks the exact item instance and destination again before the action.
It reports success only after it observes the candidate GUID in the intended equipment slot.
Native binding, refund, and trade confirmation dialogs remain under player control.

Swap results use an independent single frame. They do not change the equipment record schema or the grid size.

```json
{"v":1,"kind":"swap","s":"session-1","g":"Player-1-ABC","id":1,"e":3,"st":"equipped","r":"confirmed","at":1792800000,"slot":1,"item":12345,"old":67890}
```

All fields are required. Unknown fields are rejected.

| Field | Meaning and bounds |
| --- | --- |
| `v`, `kind` | `1` and `swap`. |
| `s`, `g` | Session and player GUID. ASCII letters, digits, underscore, and hyphen. Maximum lengths are 40 and 48 bytes. |
| `id` | Result sequence for this session. Integer from 1 through 2,147,483,647. |
| `e` | Original equipment observation ID, with the same integer bounds. |
| `st` | `equipped`, `declined`, `failed`, or `expired`. |
| `r` | A fixed reason code from the table below. |
| `at` | Original result time in Unix seconds, from 0 through 4,102,444,800. Zero means unavailable. |
| `slot` | Target inventory slot, from 1 through 19. |
| `item`, `old` | New and previous item IDs. Maximum 2,147,483,647. New IDs start at 1. Zero means an empty previous slot. |

| Result | Valid reasons |
| --- | --- |
| `equipped` | `confirmed` |
| `declined` | `user` |
| `expired` | `timeout` |
| `failed` | `timeout`, `combat`, `changed`, `unavailable`, `locked`, `cursor`, `dead`, `restricted`, `disabled`, `left_world` |

The addon retains ten results for ten minutes and repeats them through the existing grid.
New results receive their first broadcast before older results are replayed.
With equipment fragments present, at most one of every four remaining data slots carries a swap result.
Offers take one of every three data slots first.
A new result normally reaches its next slot within eight seconds without offers, or twelve seconds with offers. Bursts can queue longer.
Normal status frames still appear at least every two seconds. Swap frames never refresh the bridge heartbeat.

HTTP status adds `equipmentSwaps` and `equipmentSwapError`.
The bridge accepts results only for the current live, online screen session and retains ten results in ID order.
Repeated IDs are deduplicated. Conflicting payloads for the same ID produce an independent swap error.
The same reset boundaries as equipment observations apply to swap results.
Older bridges without these fields remain supported for their existing telemetry features.

魔兽陪伴精灵 shows the latest results and includes three matching results in live chat context.
An `equipped` result proves a past confirmed action, not that the item remains equipped now.
Swap results do not trigger automatic model calls, voice replies, or gameplay actions.

## 魔兽陪伴精灵 equipment history (desktop 2.5.1)

魔兽陪伴精灵 saves complete equipment observations in its local user data directory.
Each game profile retains ten records across characters. New records replace the oldest records by receipt order.
Each entry includes the character name, realm, account identifier, receipt time, and original equipment record.
Repeated observations do not change the order or add another entry.
The history survives application restarts, lost connections, and character changes.
Only matching live screen observations enter the history. Demo observations do not enter it.
The files are `wow-companion-equipment-history-v1.json` and `wow-companion-forever-equipment-history-v1.json`.
At most 512 identity hashes prevent recent duplicates after discarded records or desktop restarts. These hashes contain no equipment details.

The desktop IPC state adds `equipmentHistory`, with `entries` and `storageError`.
This field does not change the screen protocol or the bridge HTTP response.
History entries are past observations. They do not prove current ownership or equipment slots.
Chat context continues to use current bridge observations. Saved history does not trigger speech or equipment actions.


## Equipment offers (2.6.0)

A single `kind=offer` frame describes the current game confirmation. It never requests a desktop game action.

Fields: `v=1`, `kind=offer`, session `s`, character `g`, equipment observation `id`, monotonic publication sequence `q`, state `st` (`ready` or `closed`), slot `slot`, new item ID `item`, plain name `n` (1–96 UTF-8 bytes), new item level `il`, old item ID `old` (0 for empty), old item level `ol` (-1 for empty), and server expiration `until` in seconds.

Item and sequence IDs range from 1 through 2147483647. Slots range from 1 through 19. Item levels range from 0 through 100000, except the empty-slot sentinel. A nonempty slot requires `il > ol`. The candidate expires within 120 seconds of creation.

The bridge orders states by `q` within the current character session. Status exposes closed states until expiry so the desktop can dismiss its prompt. After expiry, the bridge retains the last value internally to reject older frames. Duplicate frames do not refresh the heartbeat or expiry. Status adds optional `equipmentOffer` and `equipmentOfferError`. Only live screen observations expose an unexpired offer. Older bridges without this extension remain supported for existing features.

The desktop reads fixed localized text through the configured voice. With no voice, muting, or voice failure, it shows text. After playback drains, it shows Yes and No thanks for ten seconds. Yes instructs the player to confirm in game. Decline and timeout only dismiss the desktop prompt. Equipment offers do not add keyboard input, game commands, or reverse transport.

## Macro import receipts (bridge 2.13.0)

The optional WoWMacroImport addon reports `v=1`, `kind=macro`, session `s`, GUID `g`, and increasing publication serial `q`.
It also reports request `id` (empty or 32 lowercase hexadecimal characters), state `st`, reason `r`, body `hash`, and UTF-8 `bytes`.
Booleans `focus`, `input`, `chat`, and `combat` describe the import editor, any keyboard focus, the standard chat editor, and combat lockdown.
States are `idle`, `ready`, `edited`, `saved`, `error`, and `closed`.
The hash starts at 5381. For each UTF-8 byte, apply `(hash * 33 + byte) % 4294967296`.
Body normalization converts CRLF and CR into LF and removes leading and trailing ASCII whitespace.

Each companion addon allocates one in two data slots to these receipts when the importer exists.
Normal state slots remain unchanged. No receipt refreshes the character heartbeat.
The bridge accepts only increasing serials for the current live session and GUID.
It exposes a receipt for less than 2.5 seconds after its last new serial, with no capture error, pause, or demo state.
Identity and capture configuration changes clear receipts.

The desktop uses an independent native input helper to open `/import-marco <id>`, paste text, and submit with Ctrl+Enter.
It requires a verified game window, live combat state, matching editor receipts, and a saved-body readback.
This adds no game-to-desktop command endpoint and does not execute the saved macro.

## Group buff observations

The additive `kind=buff` frame is a single WCP1 or WCF1 payload. Fields: `v=1`, `kind=buff`, session `s`, GUID `g`, entry `e`, publication sequence `q`, status `st`, spell ID `spell`, localized spell `name`, `missing`, `checked`, `total`, `instanceType`, and `instanceID`.

Status is `inactive`, `waiting`, or `ready`. Counts satisfy `0 <= missing <= checked <= total <= 40`. A ready frame requires a supported learned spell and at least one confirmed missing member. Inactive frames clear all observations. Unreadable members never count as missing.

The bridge exposes `groupBuff` for six seconds after a new sequence. It requires a current matching session, GUID, and instance. Frozen or older sequence numbers cannot renew freshness, even after capture resumes. Combat, death, offline status, and instance changes hide the observation.

Buff and calendar frames alternate in the same reserved quarter of data slots. Each now arrives every four seconds. Heartbeat, macro, and equipment slot allocations stay unchanged. No game command is carried.
## 背包库存扩展（桥接 2.16.0）

`inv` 是独立于角色心跳的只读库存分片，适用于正式服 `WCP1` 与无限服 `WCF1`。主心跳仍为 v3，最多 504 字节。

每片为 `{v:1,kind:"inv",s,g,id,p,n,d}`。`s`、`g` 为会话和角色 GUID，`id` 为递增修订，`p` 从 1 开始，`n` 最多 274；`d` 为最多 240 个原始 JSON 字节的规范 Base64。中间片必须恰好 240 字节。

完整 JSON 最多 65,536 字节，格式为：

```json
{"v":1,"id":1,"session":"session-1","guid":"Player-1","observedAt":1793490000,"source":"bags","bank":"unknown","complete":true,"items":[{"itemID":12359,"quantity":7}]}
```

`observedAt` 是游戏服务器采集时间，单位为秒。`items` 按物品 ID 严格升序、不可重复，最多 1,000 条；ID 与数量为 1 到 2,147,483,647 的整数。

`complete` 指随身背包采集完整性，不代表银行已知，也不等于分片是否完整。受限、秘密或失败读数不能变成零；部分采集的已有数量只代表下界。银行固定 `unknown`，不读取个人银行或账号银行。

接收端验证实时角色身份与全部分片后，原子发布修订，并记录独立的 `inventoryReceivedAt`。重复片不增加接收片数、不更新收到时间或角色心跳。冲突、错角色、错会话、失效修订均不能替换新库存。

桥接状态增加必填可空 `inventory`、`inventoryReceivedAt`、`inventoryError`。新修订未拼完时隐藏旧库存；演示、离线、暂停、错误和过期时不提供自动库存。最多两个在途修订，20 分钟超时。采集时间过期 20 分钟或超前超过 120 秒时拒绝；备料界面采用更短的新鲜度规则。


## 任务遥测（桥接 2.18.0）

主心跳保持 v3，不增加字段。任务使用独立 `kind:qlog` 分片，字段与库存分片一致：`v,kind,s,g,id,p,n,d`；`id` 是本插件会话内单调增加的任务修订，单块最多 240 字节，最多 137 块，拼装后 UTF-8 JSON 最多 32 KiB。独立在途上限两份，20 分钟绝对超时和采集时间上限，未来容忍 120 秒；不会借分片刷新角色心跳。桌面可以使用更严格的新鲜度要求。

快照字段为 `v,id,session,guid,observedAt,source:quest-log,log,completion`。

- `log` 包含 `complete,truncated,total,entries`。最多 50 条，按 questID 排序。`total:null` 表示读取未知；折叠／隐藏任务导致无法覆盖完整日志时 `complete:false`，不展开或改变玩家任务界面。
- `entries` 含 `questID,title,level,header,readyForTurnIn,failed,objectivesComplete,objectives`。文字和不可读标量为 null。`objectivesComplete` 仅表示目标列表读取完整，不代表目标已完成。`readyForTurnIn` 也不代表任务已交付。
- 每个任务最多 8 个目标，保留 `index,text,type,fulfilled,required,finished`。不从进度文字猜数量，缺少数值不补零；目标和整份负载截断有明确覆盖标记。
- `completion` 包含 `source,scope,complete,truncated,total,ids,turnIns`。`source` 为 `completed-api`／`session-events`／`unknown`；`scope` 固定 `unknown`，完成 API 文档没有证明其历史标记属于当前角色还是账号，不能据此称当前角色已经交付。
- `ids` 最多 512 个去重升序 ID，仅来自 `C_QuestLog.GetAllCompletedQuestIDs` 的公开返回值。其 complete 仅指该次 API 返回集合覆盖完整，不表示所有游戏任务都已完成；截断或缺席的 ID 不足以证明未完成。
- `turnIns` 最多 32 条去重的 `{questID,observedAt}`，只有 `QUEST_TURNED_IN` 提供真实会话交付证据，数量超过上限明确 truncated。移除任务、完成目标、关闭对话或 readyForTurnIn 均不能生成交付记录。

`/api/status` 增加必填可空 `quests,questsReceivedAt,questsError`。乱序、重复、冲突和旧修订独立处理，不挤占装备／库存拼装。新修订在途时隐藏旧任务快照；不同角色／会话、离线、过期、暂停、演示和读取错误不能提供当前任务。游戏端在初次传输完成后约 60 秒重采安静日志，任务与背包公平分享后台时隙，不阻塞新装备／比较帧。

正式服此链路仅提供客户端实际只读任务观测，不关联无限图鉴任务资料，也不采集任务坐标或自动操作游戏。

2.25.0 增加可选 `advice:{v:1,playerLevel,candidates}` 能力，qlog 快照及分片版本保持不变。`playerLevel` 为采集时的公开角色等级，未知时为 null 且候选为空。
插件独自选择 `ready`、`turned-in`、`level-risk`、`leveling` 候选，每项为 `{kind,questID,eventAt}`，最多 83 条且三字段组合不能重复。状态候选 eventAt 为 null；事件候选使用现实时间戳。
非交付候选必须引用当前保留日志条目；交付候选必须引用同 ID、同时间的真实 turnIns 记录。裁剪日志时同步重建候选，不能留下悬空引用。
等级风险沿用高于角色至少 5 级的规则；升级后任务候选只由真实 `PLAYER_LEVEL_UP` 触发，在角色当前等级 -5～+2 范围内选择一个未失败、未就绪的已知任务，最多保留 120 秒。交付候选最多保留 180 秒。
桌面只校验角色、会话、观测等级、时效和候选关联，保留启动基线、回执与全局三分钟播报冷却，不再重新计算任务等级差或轮询推断升级。没有 advice 的旧资料继续支持显示、档案和用户主动查询，不触发主动任务提醒。

## 已提交天赋观测（桥接 2.19.0）

保持主心跳 v3，新增独立 `kind:traits` 分片，沿用 `v,kind,s,g,id,p,n,d` 字段；最多 274 块／65,536 字节，单块 240 字节。最多两份独立在途修订，20 分钟绝对拼装／采集期限，未来容忍 120 秒；不会借天赋分片刷新心跳。桌面可采用更严格的观测新鲜度，不能用接收时间替代采集时间。

`TalentSnapshot` 含 `v,id,session,guid,observedAt,source:class-traits`、可空的 `clientBuild,locale,class,classID,specID,configID,configName,configType`，以及 `status,hasStagedChanges,scope:selected-nodes,complete,truncated,treeIDs,knownZeroNodes,nodes`。构建只在 GetBuildInfo 能组合出完整版本与 build 号时提供；classID 来自 UnitClass 第三公开返回值，specID 来自 GetSpecializationInfo 的真实 ID，不以 token 表或专精索引猜测。

- `active` 表示稳定的实际活动配置：GetActiveConfigID、Combat／CamelotCombat 配置类型、configInfo.ID／树列表、职业／专精／构建前后一致，ConfigHasStagedChanges 两次为 false；节点 ID、rank 和 committed-entry 列表的二次指纹也一致。Combat 是配置类型，不是角色必须处于战斗。
- `staged` 表示有未提交编辑；`unknown`／`inaccessible` 表示无法确认或读取受限。三者都不提供 selected nodes／known zeros，不读取天赋界面预览配置，不把预览效果当生效。trait 变化可中断旧 active 的首轮传输，先送小型失效修订再重新采样。
- 最多 8 个真实 trait tree、128 个已投入或有 active rank 的节点。每个节点保留 `treeID,nodeID,ranksPurchased,activeRank,maxRanks,isAvailable,isVisible,meetsEdgeRequirements,entriesComplete,entries,conditionsComplete,conditions`。快照 active 不保证每个已投入节点都正在授予效果；投入与 active rank 分开，未知不补零。
- 每节点最多 8 个 `entries`，每项 `entryID,definitionID,spellID,rank,isActive`。来源是 entryIDsWithCommittedRanks；entry.rank 只在与 activeEntry 精确匹配时读取，否则 null。node／entry／definition／spell 使用各自 ID 空间，不能互换或根据位序推算。
- 最多 8 条公开条件，保留 `conditionID,isMet,playerLevel,spentAmountRequired,traitCurrencyID`。条件 ID 不匹配、secret 或缺失时不宣称条件已满足，不推导来源没有给出的前置关系。
- `knownZeroNodes` 最多 1024 个 `{treeID,nodeID}`，只由稳定配置下两次实际读取都为 `ranksPurchased=0` 与 `activeRank=0` 的节点提供。没有导出的节点永远不能按零 rank 处理。空／未加载树、截断、部分读取有明确 coverage，完整标记只涉及本次 API 观测。
- 两种节点列表共享 64 KiB。先截断 zero，再截断 selected，并标记 partial；采用二分前缀预算避免逐项重编码。任务／库存／天赋首轮公平轮转，装备后台保留时隙，新获取装备与比较保持优先，后续重放有界。

桥接增加必填可空 `talents,talentsReceivedAt,talentsError`。更新修订在途、错会话／角色、过期、暂停、演示、错误或职业／专精与当前心跳不一致时隐藏当前观测；专精心跳短暂落后只暂缓显示，不永久拒绝已校验的新天赋修订。安静配置首轮发送结束后约 60 秒重采。采集 runtime 最低要求桥接 2.19。

这条链路不调用 Commit／Load／Stage／Refund／Purchase API，不读取其他玩家，不进行 DPS 模拟或自动换装。装备解释复用已有 19 槽快照、完整实例链接、词条与 tooltip，不新增一套装备采集。

## 正式服只读查询（桥接 2.17.0 引入）

这是与 `WCP1`／`WCF1` 屏幕采集分离的 HTTP 查询模式。它使用同一桥接程序的 `--query-only` 分支，默认本机端口 18767，不依赖玩家状态、游戏窗口或陪伴开关。

CLI 必须由主进程传入选定数据库的绝对路径、随机 64 位小写十六进制 `--query-token` 与规范 `--query-instance` UUID。所有请求携带 `X-Wow-Query-Token`。`GET /health` 返回 `mode:query-only`、`capabilities:[retail-db2]` 和该实例 UUID；主进程必须核对，不能复用采集桥接。

`POST /api/retail/query` 的严格判别请求为：

```json
{"operation":"stats"}
{"operation":"search","kind":"item","query":"瑟银","limit":20,"offset":0}
{"operation":"fetch","id":"map:0"}
```

`kind` 为 `item`、`map`、`uimap`、`area`、`spell`、`encounter`。ID 为 0 到 2,147,483,647 的整数，不接受前导零。查询名最多 160 字符；limit 默认 20、最大 50，offset 默认 0、最大 10,000。不接受额外路径或 SQL 参数。

响应固定包括 `operation`、`outcome`、可空 `source`、`entries`、`offset`、`limit`、`hasMore`、`notices` 与 ISO `receivedAt`。`outcome` 为 `ok`、`empty`、`not_found` 或 `error`；错误另附固定 `errorCode`。stats 另含 `stats.counts` 对象，以六种 kind 为键，对应当前导出记录行数。

source 固定 `name:正式服本地 DB2`、`game:retail`、`product:wow`、`localOnly:true`，并附 `build`、`locale`、`exportedAt`、`hotfixesApplied`、不透明 `datasetId` 和实际依赖 `tables`。table 只含 `name/status/rows/encrypted`。datasetId 反映公开元数据、文件长度和修改时间，不是源库内容哈希证明。

entry 包括 typed `id`、`kind`、`numericId`、`title`、`fields:[{key,value}]`、`links:[{kind,id,title?}]` 和 `notices`。fields 保留原 DB 列名及字符串值，NULL 省略并提示缺失，links 只能关联本地实体。每条 8 KiB，整份 512 KiB；截断字段明确提示且不删除分页行。

查询只读固定八张原表（Item、ItemSparse、Map、UiMap、AreaTable、SpellName、Spell、DungeonEncounter），不执行用户 SQL 或存储视图。每次验证元数据／列签名、两秒进度预算及查询前后文件身份。数据库改动、缺失、不可读、无效和超时均作为独立错误，不冒充无查询结果。
