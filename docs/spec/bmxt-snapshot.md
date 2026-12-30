# BMXT-SNAPSHOT/1 — BMXt snapshot format

Status: **normative** for every BMXt host that writes, stores, searches, or opens snapshots (Chrome extension, Firefox extension, terminal `bmxt` CLI / daemon).

日本語版: [docs/ja/spec/bmxt-snapshot.md](../ja/spec/bmxt-snapshot.md)

## 0. Purpose and design stance

A snapshot is the text of a web page saved as one Markdown file. `snapshot -save` writes one file per save. `snapshot -watch` keeps one merged file per watched URL and capture mode. `snapshot -scan` adds captures to that same watch file. Watches capture only while a BMXt prompt window is open; registrations persist.

This document fixes the file format, naming, layout, capture modes, watch merge promises, limits, and search scope. Each element has a compatibility class so that a later change can decide whether backward compatibility is required.

Command usage is in [snapshot](../commands/snapshot.md).

## 1. Single source of truth

| Artifact | Role |
|----------|------|
| `shared/manifest/bmxt-snapshot.json` | **Definition SoT**: spec and store versions, frontmatter fields, capture values, layout names, limits |
| `scripts/codegen/snapshot-spec.mjs` | Generator (`pnpm run codegen`) |
| `shared/lib/features/snapshot/snapshot-spec.gen.ts` | Generated TS constants |
| `shared/crates/bmxt-core/src/generated/snapshot_spec.rs` | Generated Rust constants |
| `shared/crates/bmxt-core/src/snapshot_spec.rs` | Rust reader and naming rules, used by the CLI |
| `shared/crates/bmxt-core/src/snapshot_rule.rs` | Capture rule validation, URL scope matching, and candidate order, shared with the extension through WASM |
| `shared/crates/bmxt-core/src/snapshot_remote.rs` | Maps snapshot requests from a Family peer onto local effects after revalidation |
| `shared/crates/bmxt-core/src/file_transfer.rs` | File transfer state, read and search limits |
| `shared/lib/features/snapshot/snapshot-markdown.ts`, `snapshot-watch-filename.ts`, `snapshot-bundle-layout.ts` | TS reader and naming rules |
| `shared/manifest/snapshot-fixtures/conformance.json` | **Conformance fixtures** — both languages MUST produce the same results |

Do not hand-edit generated files; `pnpm run check:generated` fails on drift.

## 2. Compatibility classes

| Class | Elements | Default handling |
|-------|----------|------------------|
| **Persistent** | Saved Markdown, common frontmatter fields, file names, layout, `snapshot://store/path`, capture rule files | Keep compatibility. A breaking change bumps the spec version and provides a migration path |
| **State** | Watch registry and internal store in the IndexedDB `bmxt_snapshots`, storage config `bmxt_snapshot_storage_v1`, `index.json` | Carry over in principle. Tell the user when it cannot be read |
| **Transient** | `snapshots/cache/`, the cache stores in `bmxt_snapshots`, the tab title mark, open-cache copies | May be discarded |

Every change to this spec records the class of the element, whether the version is bumped, and how old data is handled.

## 3. Versioning

1. Every document carries `snapshotSpec: 1` in its frontmatter. A document without the field is read as version 1.
2. The value is a decimal integer from 1 to 999999 without a leading zero. Any other value is malformed.
3. Watch merged files and cache files also carry the version in their file names (§5).
4. Adding an optional field or a new `capture` value does **not** bump the version. Readers ignore unknown fields.
5. Removing, renaming, or changing the meaning of a common field, and changing watch URL normalization or the file name scheme, **does** bump the version.
6. A document of an unknown or malformed version may be searched and viewed, and MUST NOT be overwritten.
7. The spec is named BMXT-SNAPSHOT/*N* after its version.

## 4. File format

A document is UTF-8 text. It starts with a frontmatter block fenced by lines that are exactly `---`. Each field is one `key: value` line. Writers quote `title`, `url`, `savedAt`, and `capturedAt` as JSON strings and write the other fields bare.

### 4.1 Common fields

| Field | Value |
|-------|-------|
| `title` | Page title, or `(no title)` |
| `url` | Origin URL of the page |
| `savedAt` | ISO 8601 time of the write |
| `source` | `bmxt` |
| `snapshotSpec` | `1` |

The body follows a blank line and a `# <title>` heading. The body is plain text taken from the page.

### 4.2 Watch fields

A merged watch file adds:

| Field | Value |
|-------|-------|
| `watch` | `exact-url` |
| `capture` | Capture mode (§6) |

### 4.3 Cache fields

A cache file has only `url`, `capturedAt`, `source: bmxt-watch-cache`, `snapshotSpec`, and `capture`, followed by the captured text.

### 4.4 Rule fields

A `-save`, merged watch, or cache file captured with a capture rule (§6.1) appends these optional fields after its other fields:

| Field | Value |
|-------|-------|
| `rule` | Rule id |
| `ruleHash` | Hash of what the rule captures |

### 4.5 Reading

- The block starts at the first byte with `---\n` or `---\r\n` and ends at the next line that is exactly `---`. Without a closed block, no fields are read.
- A key must start at the beginning of the line. The first non-empty value wins.
- A value wrapped in `"` is decoded as a JSON string. If decoding fails, the inner text is used as is.

## 5. Identity and layout

```text
snapshots/
  index.json
  2026-12-28-notes.md
  watch-v1-body-example-com-0176574f.md
  cache/
    watchcache-v1-body-0176574f-20261228000000000.md
  rules/
    example-com-1a2b3c4d.json
```

| Kind | File name |
|------|-----------|
| `-save` | `YYYY-MM-DD-<slug>.md` (local date; slug from the title, or the host). A collision appends `-2`, `-3`, … |
| Watch merged file | `watch-v<version>-<capture>-<host>-<urlhash>.md` |
| Watch cache file | `watchcache-v<version>-<capture>-<urlhash>-<stamp>.md` |
| Capture rule | `rules/<id>.json` |

- `<host>` is the lowercased host name without a leading `www.`, with runs of other characters replaced by `-`, cut to 40 characters. `page` is used when nothing remains.
- `<urlhash>` is the FNV-1a 32-bit hash of the normalized URL over its UTF-16 code units, written as 8 lowercase hex digits.
- `<stamp>` is the digits of the ISO 8601 capture time, up to 17 digits.
- The normalized watch URL is `origin + pathname + search + hash` of an `https` URL as parsed by the WHATWG URL parser.

`index.json` is `{ "version": 1, "entries": [{ id, fileName, title, url, savedAt }] }`. New entries use `snapshot:<fileName>` as `id`, so rewriting a watch file keeps its id. Older ids already stored are read as they are.

The absolute path of a snapshot is `snapshot://<store>/<path>`, where `<store>` is `internal` or `bridge`.

## 6. Capture modes

| `capture` | Default | Content |
|-----------|---------|---------|
| `body` | yes | The whole `document.body.innerText` |
| `rule` | no | The text of the elements selected by a capture rule (§6.1) |

1. A capture value matches `[a-z0-9]{1,16}` and is declared in `shared/manifest/bmxt-snapshot.json`.
2. Each capture mode writes its own merged file and its own cache files.
3. One URL is watched in one capture mode at a time. Changing the mode requires `snapshot -unwatch` first.
4. A watch entry runs only when its `capture` is known and its file name has this spec version, the same capture, and the hash of its URL.
5. Any other entry is kept and paused. `snapshot -watch-list` shows it as paused, and `snapshot -unwatch` removes it.

### 6.1 Capture rules

A capture rule is an explicit exception chosen by the user. It applies only when `snapshot -save` or `snapshot -watch` is given `--rule <id>`.

```json
{
  "version": 1,
  "id": "example-com-1a2b3c4d",
  "scope": "exact",
  "url": "https://example.com/app/1",
  "include": ["main [role=log]"],
  "exclude": ["[data-testid=toolbar]"],
  "updatedAt": "2026-12-28T00:00:00.000Z"
}
```

| `scope` | Stored `url` | Matches |
|---------|--------------|---------|
| `exact` | The normalized URL | The same normalized URL |
| `path` | Origin and path without a trailing `/` | The same origin and that path or a path below it (`/app` matches `/app/1`, not `/apple`) |
| `host` | Origin followed by `/` | The same origin |
| `domain` | `https://<host>/` | That host name and its subdomains |

1. `id` matches `[a-z0-9-]` and is at most 64 bytes. A new id is `<host>-<8 random hex digits>` and does not change on update. The file name is `<id>.json`.
2. `url` is stored in the canonical form of its scope. Scopes do not use regular expressions.
3. `include` has at least one CSS selector. `exclude` may be empty. Selectors contain no control characters and no braces.
4. Matching `include` elements are taken in document order, and an element inside another matched element is skipped. Their `innerText` is joined with a blank line. The content of `exclude` elements is left out without changing the page DOM. Only the top document is searched.
5. When no `include` selector matches, nothing is captured and the full body is never used instead. `-save` and the start of `-watch` fail. A running watch skips that capture and reports it in `-watch-list` and the title mark `[BMXt watch: no match]`.
6. A rule that does not exist or whose scope does not cover the target URL is an error, and nothing is saved.
7. Candidates for `--rule` are the matching rules, narrowest scope first (`exact`, `path`, `host`, `domain`), then the longer URL.
8. `ruleHash` is the FNV-1a 32-bit hash (§5) of the compact JSON array `[include, exclude]`.
9. Updating or deleting a rule stops every watch that uses it, as `snapshot -unwatch` does.
10. A rule of an unknown `version` is not used and MUST NOT be overwritten.

## 7. Watch merge

The merge takes the saved body and the cached captures of the same URL, capture mode, and version. The algorithm itself is not fixed. Its result MUST:

1. Keep the before/after order of the page text.
2. Not repeat the same passage.
3. Keep lines that were once written, even after their captures leave the cache.
4. Separate passages whose relative position cannot be determined with the line `<!-- bmxt watch gap -->`.

One merge reads the newest cache files up to 20 000 000 bytes (§8); older content is kept through the saved body.

Captures that share only a common tail are joined without a gap, and each group of overlapping content stays together.

**Resume.** After `snapshot -unwatch`, watching the same URL again with the same version and capture mode continues the existing merged file. If that file cannot be resumed, it is left untouched and the command reports an error.

With `capture: rule`, the merged file and the cache files are reused only when `rule` and `ruleHash` equal those of the current rule.

**Version bump.** Merged files of an older version stay as they are, and the new version starts a new file.

## 8. Limits

Sizes are UTF-8 bytes.

| Limit | Value | On excess |
|-------|-------|-----------|
| `-save` body | 50 000 000 | Truncated |
| Merged watch body | 50 000 000 | Watching stops appending and the entry is marked capped |
| One watch capture | 50 000 000 | Clipped |
| `snapshots/*.md` on the CLI bridge, open-cache, external folder, and Vault | 50 100 000 | Rejected |
| `snapshots/cache/*.md` on the CLI bridge | 50 100 000 | Rejected |
| `snapshots/index.json` on the CLI bridge | 600 000 | Rejected |
| File name | 184 | Rejected |
| Watched URL | 2 048 | Rejected |
| Internal store files | 500 | Oldest files are dropped. Files of running watches are kept |
| Watched URLs | 20 | New watches are refused |
| Cache files per URL | 48 | Oldest cache files are dropped |
| Cache total per URL | 100 000 000 | Oldest cache files are dropped |
| Cache read by one merge | 20 000 000 | Older cache files are left out of that merge. The newest one is always used |
| Text shown by `snapshot -read` or `-rule-preview` | 2 000 000 | The rest is left out with a notice |
| Matching lines per snapshot in the browser's search | 100 | Further lines are not reported |
| Lines per snapshot in the browser's search with an empty pattern | 3 | Only the first lines are shown |
| Capture rules | 100 | New rules are refused |
| Selectors per `include` or `exclude` | 8 | Rejected |
| One selector | 512 | Rejected |
| One rule file | 8 192 | Rejected |
| Rule id | 64 | Rejected |

## 9. Stores

The extension keeps snapshots, watch registrations, and the watch cache in the IndexedDB database `bmxt_snapshots`. Each file is its own record, and metadata is kept apart from the body so that listing does not read bodies.

| Object store | Key | Value |
|--------------|-----|-------|
| `meta` | `version` | `1` |
| `snapshot_meta` | file name | `{ id, fileName, title, url, savedAt, bytes, writable }` |
| `snapshot_body` | file name | Markdown text — canonical copy |
| `watch` | `entries` | `{ version: 1, entries: [{ url, fileName, title, capture, lastCacheFileName, lastFingerprint, updatedAt, capped, rule?, ruleMissing? }] }` |
| `cache_meta` | cache file name | `{ url, fileName, capturedAt, bytes }` |
| `cache_body` | cache file name | Cache Markdown text |

A watch entry refers to its merged file by `fileName` and to its latest capture by `lastCacheFileName`. `lastFingerprint` is the SHA-256 of the latest capture with whitespace collapsed. `bmxt_snapshot_watch_revision_v1` in `chrome.storage.local` holds a timestamp that changes with the registry, so open pages reload it.

| Store | Shape |
|-------|-------|
| `bmxt_snapshot_rules_v1` | `{ version: 1, rules: [<rule>] }` — canonical copy of the capture rules |
| `snapshots/index.json` | `{ version: 1, entries }` |

When a store declares a `version` other than 1, BMXt MUST NOT overwrite it. `snapshot -watch`, `-unwatch`, and `-watch-list` report this to the user.

**Migration from `chrome.storage.local`.** On first use, `bmxt_snapshots_v1` and `bmxt_snapshot_watch_v1` are copied into `bmxt_snapshots`. Each old key is removed only after the copy was read back, so an interrupted move runs again. A watch body whose merged file is missing is written as that file. The old cache `bmxt_snapshot_watch_cache_v1` is discarded. An old key of an unknown version is left untouched.

## 10. Search and CLI

1. Search, reload, and `index.json` cover `.md` files directly under `snapshots/`. `snapshots/cache/`, `snapshots/rules/`, and names starting with `watchcache-` are excluded.
2. The CLI bridge accepts `snapshots/index.json`, `snapshots/<safe>.md`, `snapshots/cache/<safe>.md`, and `snapshots/rules/<id>.json`. `<safe>` uses only `A-Z a-z 0-9 . _ -`.
3. The CLI reads frontmatter with the same rules as the extension (§4.5).
4. `snapshot -read --path <path>` prints a snapshot from the internal store, up to the limit in §8. With `--device <id>`, snapshot commands run on that Family browser through `snapshot_query` and `snapshot_ops` (BMXT-WIRE/2 §8). The stored format does not change.
5. Search reads one snapshot at a time. A browser's local search reads only the CLI bridge snapshots that are not in its internal store.
6. On the CLI bridge, the CLI updates `snapshots/index.json` after each snapshot it commits and refuses to overwrite a document, rule, or index of an unknown version.

## 11. History

| Version | Change |
|---------|--------|
| 1 | First edition. Adds `snapshotSpec`. Pre-release watch modes (`full-document`, `viewport-stitch`, `body-diff`) are dropped. Markdown saved by them remains readable as an ordinary snapshot, and their watch entries are listed as paused |
| 1 | Adds capture rules: `capture: rule`, optional `rule` and `ruleHash`, `snapshots/rules/`, and `bmxt_snapshot_rules_v1`. The version stays 1 and existing data is unchanged |
| 1 | Raises the size limits to about 50 MB and moves the internal stores into IndexedDB (§9). The version stays 1. Saved Markdown is unchanged, and the old `chrome.storage.local` stores are migrated |
