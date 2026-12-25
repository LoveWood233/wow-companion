> 2026-12-12 已停用。桌面程序只使用当前资料目录，不再探测或转换旧版数据。以下为历史设计。

# wow-companion identity and saved data migration

Date: 2026-11-10

## Context

The desktop product now uses `wow-companion` for its identity, package scope, protocols, and saved data.
The default profile moves from `%USERPROFILE%/.airi-wow-companion` to `%USERPROFILE%/.wow-companion`.
Renaming the directory alone does not migrate browser keys, character extensions, media databases, or protocol URLs.

## Decision

The migration has two independent boundaries.
`ProfileMigration` copies an offline profile before Electron opens the destination.
`migrateBrowserIdentity` converts saved browser data before any application store starts.
The migration modules retain old identifiers solely to identify existing data.
Normal application code reads and writes only the new identity.

### Filesystem profile

The caller must first close every process that owns the source profile.
Electron locks belong to one profile path, so the new profile lock cannot exclude an instance using the old path.
The migration requires an explicit offline confirmation from the caller.
The normal startup path cannot infer this confirmation from a stale `lockfile`.

The source directory remains intact as the rollback copy.
Migration copies all regular files and directories, including browser databases, SQLite sidecars, imported models, credentials, and application settings.
Only root process lock artifacts are excluded.
Symbolic links and special files stop migration, because a copied profile must not escape its source directory.

The copy first enters a unique sibling staging directory.
Every copied file is verified against its source with SHA-256.
A second source inventory detects changes during the copy.
Only a verified copy can replace an absent or empty destination.
An existing destination with data wins and is never merged or overwritten.
An interrupted staging copy has no authority and cannot become the active profile.

### Browser data

Every renderer awaits the same origin-wide Web Lock before stores initialize.
A completion marker is written only after all data migrations succeed.
Existing destination records win, so a retry cannot overwrite changes already made under the new identity.
Old records remain available for rollback.

| Saved data | Previous identity | New identity |
| --- | --- | --- |
| Local storage keys | `airi-*` | `wow-companion-*` |
| Character extension | `extensions.airi` | `extensions.wowCompanion` |
| Character sync field paths | `/extensions/airi/*` | `/extensions/wowCompanion/*` |
| Local records | `airi-local:*` | `wow-companion-local:*` |
| Sync outbox | `airi-sync-queue:*` | `wow-companion-sync-queue:*` |
| Chat media database | `airi-chat-assets` | `wow-companion-chat-assets` |
| Sticker database | `airi-stickers` | `wow-companion-stickers` |
| Model URL scheme | `airi-model:` | `wow-companion-model:` |
| Speech model URL scheme | `airi-sherpaw:` | `wow-companion-sherpaw:` |

Structured migration changes only owned keys and recognized URL schemes.
It preserves user messages, prompts, API keys, blobs, and unrelated extension fields.
IndexedDB and local storage are read through their browser APIs.
No migration edits LevelDB files or performs replacement inside their bytes.

## Ordering

```text
Offline migration command
  -> close old profile owners
  -> ProfileMigration.run({ sourceIsOffline: true })
  -> start Electron with .wow-companion
  -> await migrateBrowserIdentity()
  -> initialize application stores
```

Direct startup uses only the new default profile or an explicit `APP_USER_DATA_PATH` override.
Operators can migrate an older AppData profile with the same offline tool and an explicit source path.
The tool never guesses which AppData or MSIX view contains the authoritative profile.

## Validation

Filesystem tests cover byte preservation, sidecars, conflicts, offline confirmation, path containment, symbolic links, and idempotence.
Browser tests use real IndexedDB, local storage, Web Locks, and blobs.
They cover a retry, existing destination values, character extensions, protocol URLs, chats, media, and sticker images.
