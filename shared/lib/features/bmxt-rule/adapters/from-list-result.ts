import type { ListFieldValue, ListRecord, ListResult } from "../../command-line/list-output/types.ts"
import {
  fileNameFromSnapshotPath,
  snapshotAbsolutePath,
  webChannelAbsolutePath
} from "../../command-line/inter-command/resource-identity.ts"
import {
  bmxtRuleKindForSearchHitSource,
  LIST_KIND_TO_BMXT_RULE_KIND
} from "../../command-line/inter-command/vocabulary.ts"
import { BMXT_RULE_SCHEMA, type BmxtRuleRecord, type BmxtRuleScalar, type BmxtRuleStream } from "../types.ts"
import { bmxtRuleProducer, bmxtRuleRecord } from "../entries.ts"

function toScalar(value: ListFieldValue | undefined): BmxtRuleScalar | undefined {
  if (value === undefined) {
    return undefined
  }
  return value
}

function stringScalar(value: ListFieldValue | undefined, fallback = ""): string {
  if (value === null || value === undefined) {
    return fallback
  }
  return String(value)
}

function isRemoteRecord(record: ListRecord): boolean {
  return record.fields.remote === true
}

function operableTabId(record: ListRecord): BmxtRuleScalar | null {
  if (isRemoteRecord(record)) {
    return null
  }
  return toScalar(record.fields.tabId) ?? null
}

function optionalString(record: ListRecord, key: string): string | null {
  const value = record.fields[key]
  if (typeof value !== "string") {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function identityFields(
  record: ListRecord,
  channel: string,
  absolutePath: string
): Record<string, BmxtRuleScalar> {
  const out: Record<string, BmxtRuleScalar> = {
    channel
  }
  const stored = optionalString(record, "absolutePath")
  const path = stored ?? absolutePath
  if (path.length > 0) {
    out.absolutePath = path
  }
  return out
}

function deviceFields(record: ListRecord): Record<string, BmxtRuleScalar> {
  const out: Record<string, BmxtRuleScalar> = {}
  const deviceId = record.fields.deviceId
  if (typeof deviceId === "string" && deviceId.length > 0) {
    out.deviceId = deviceId
  }
  const deviceName = record.fields.deviceName
  if (typeof deviceName === "string" && deviceName.length > 0) {
    out.deviceName = deviceName
  }
  if (isRemoteRecord(record)) {
    out.remote = true
  }
  return out
}

function listRecordToBmxtRuleRecord(record: ListRecord): BmxtRuleRecord {
  switch (record.kind) {
    case "tabs.tab": {
      const url = stringScalar(record.fields.url)
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["tabs.tab"], {
        url,
        pageTitle: stringScalar(record.fields.title),
        tabId: operableTabId(record),
        windowId: toScalar(record.fields.windowId) ?? null,
        groupId: toScalar(record.fields.groupId) ?? null,
        active: toScalar(record.fields.active) ?? false,
        ...identityFields(record, "page", webChannelAbsolutePath(url)),
        ...deviceFields(record)
      })
    }
    case "tabs.window":
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["tabs.window"], {
        pageTitle: stringScalar(record.fields.title),
        windowId: toScalar(record.fields.windowId) ?? null,
        focused: toScalar(record.fields.focused) ?? false,
        url: "",
        ...deviceFields(record)
      })
    case "tabs.group": {
      const rawTitle = stringScalar(record.fields.title)
      const displayLabel = stringScalar(record.fields.label)
      const titleForRule = rawTitle.length > 0 ? rawTitle : displayLabel
      const colorRaw = toScalar(record.fields.color)
      const fields: Record<string, BmxtRuleScalar> = {
        pageTitle: titleForRule,
        label: displayLabel,
        title: rawTitle,
        windowId: toScalar(record.fields.windowId) ?? null,
        groupId: toScalar(record.fields.groupId) ?? null,
        url: "",
        ...deviceFields(record)
      }
      if (typeof colorRaw === "string" && colorRaw.length > 0) {
        fields.color = colorRaw
      }
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["tabs.group"], fields)
    }
    case "search.hit": {
      const source = stringScalar(record.fields.source, "search")
      const kind = bmxtRuleKindForSearchHitSource(source)
      const fields: Record<string, BmxtRuleScalar> = {
        url: stringScalar(record.fields.url),
        pageTitle: stringScalar(record.fields.title),
        index: toScalar(record.fields.index) ?? null,
        source,
        tabId: operableTabId(record),
        hitCount: toScalar(record.fields.hitCount) ?? 0,
        pattern: stringScalar(record.fields.pattern),
        ...deviceFields(record)
      }
      const bookmarkId = toScalar(record.fields.bookmarkId)
      if (typeof bookmarkId === "string" && bookmarkId.length > 0) {
        fields.bookmarkId = bookmarkId
      }
      const parentId = toScalar(record.fields.parentId)
      if (typeof parentId === "string" && parentId.length > 0) {
        fields.parentId = parentId
      }
      const dateAdded = toScalar(record.fields.dateAdded)
      if (typeof dateAdded === "number" && Number.isFinite(dateAdded)) {
        fields.dateAdded = dateAdded
      }
      const lastVisitTime = toScalar(record.fields.lastVisitTime)
      if (typeof lastVisitTime === "number" && Number.isFinite(lastVisitTime)) {
        fields.lastVisitTime = lastVisitTime
      }
      const visitCount = toScalar(record.fields.visitCount)
      if (typeof visitCount === "number" && Number.isFinite(visitCount)) {
        fields.visitCount = visitCount
      }
      const path = optionalString(record, "path")
      if (path !== null) {
        fields.path = path
        fields.fileName = fileNameFromSnapshotPath(path)
      }
      const store = optionalString(record, "store")
      if (store === "internal" || store === "bridge") {
        fields.store = store
      }
      const channel =
        kind === "markdown.file"
          ? "snapshot"
          : kind === "page.open"
            ? "page"
            : kind === "bookmark" || kind === "bookmark.folder"
              ? "bookmark"
              : kind === "history"
                ? "history"
                : optionalString(record, "channel") ?? source
      const fallbackPath =
        channel === "snapshot"
          ? snapshotAbsolutePath(store ?? "", path ?? "")
          : webChannelAbsolutePath(stringScalar(record.fields.url))
      Object.assign(fields, identityFields(record, channel, fallbackPath))
      return bmxtRuleRecord(kind, fields)
    }
    case "dom.node":
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["dom.node"], {
        pageTitle: stringScalar(record.display?.label ?? record.fields.line),
        index: toScalar(record.fields.index) ?? null,
        path: stringScalar(record.fields.path),
        line: stringScalar(record.fields.line),
        tabId: operableTabId(record)
      })
    case "dom.notice":
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["dom.notice"], {
        pageTitle: stringScalar(record.display?.label),
        notice: stringScalar(record.fields.notice)
      })
    case "session.row":
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["session.row"], {
        pageTitle: stringScalar(record.fields.displayName),
        index: toScalar(record.fields.index) ?? null,
        sessionId: stringScalar(record.fields.sessionId),
        active: toScalar(record.fields.active) ?? false,
        name: stringScalar(record.fields.displayName)
      })
    case "setting.field":
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["setting.field"], {
        pageTitle: stringScalar(record.display?.label ?? record.fields.key),
        key: stringScalar(record.fields.key),
        value: stringScalar(record.fields.value)
      })
    case "bookmark.folder":
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["bookmark.folder"], {
        pageTitle: stringScalar(record.fields.title ?? record.display?.label),
        bookmarkId: stringScalar(record.fields.bookmarkId),
        parentId: stringScalar(record.fields.parentId),
        url: ""
      })
    case "bookmark.item": {
      const url = stringScalar(record.fields.url)
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["bookmark.item"], {
        url,
        pageTitle: stringScalar(
          record.fields.pageTitle ?? record.fields.title ?? record.display?.label
        ),
        bookmarkId: stringScalar(record.fields.bookmarkId),
        parentId: stringScalar(record.fields.parentId),
        dateAdded: toScalar(record.fields.dateAdded) ?? null,
        ...identityFields(record, "bookmark", webChannelAbsolutePath(url))
      })
    }
    case "history.visit": {
      const url = stringScalar(record.fields.url)
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["history.visit"], {
        url,
        pageTitle: stringScalar(
          record.fields.pageTitle ?? record.fields.title ?? record.display?.label
        ),
        lastVisitTime: toScalar(record.fields.lastVisitTime) ?? null,
        visitCount: toScalar(record.fields.visitCount) ?? null,
        dayKey: stringScalar(record.fields.dayKey),
        monthKey: stringScalar(record.fields.monthKey),
        ...identityFields(record, "history", webChannelAbsolutePath(url))
      })
    }
    case "history.month":
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["history.month"], {
        pageTitle: stringScalar(record.fields.title ?? record.display?.label),
        monthKey: stringScalar(record.fields.monthKey),
        url: ""
      })
    case "history.day":
      return bmxtRuleRecord(LIST_KIND_TO_BMXT_RULE_KIND["history.day"], {
        pageTitle: stringScalar(record.fields.title ?? record.display?.label),
        dayKey: stringScalar(record.fields.dayKey),
        monthKey: stringScalar(record.fields.monthKey),
        url: ""
      })
    default: {
      const fields: Record<string, BmxtRuleScalar> = {}
      for (const [key, value] of Object.entries(record.fields)) {
        const scalar = toScalar(value)
        if (scalar !== undefined) {
          fields[key] = scalar
        }
      }
      return bmxtRuleRecord(record.kind, fields)
    }
  }
}

/** EN: Convert legacy `ListResult` (`bmxt-list/1`) into a bmxtRule stream. */
export function bmxtRuleStreamFromListResult(listResult: ListResult): BmxtRuleStream {
  const producerFields: Record<string, BmxtRuleScalar> = {
    command: listResult.command,
    subcommand: listResult.subcommand
  }
  if (listResult.meta?.sourceTabId !== undefined) {
    producerFields.sourceTabId = listResult.meta.sourceTabId
  }
  if (listResult.meta?.truncatedCapture === true) {
    producerFields.truncatedCapture = true
  }
  return {
    schema: BMXT_RULE_SCHEMA,
    producer: bmxtRuleProducer(producerFields),
    records: listResult.records.map(listRecordToBmxtRuleRecord)
  }
}
