import { buildHelpLines } from "../../bmxt-core/registry/help"
import { splitShellWords } from "../../bmxt-core/line-parse"
import { clearCandidateMenuSuppressedUntilTab } from "../../command-line/candidate-menu-open-policy.ts"
import {
  fetchListResultById,
  runPlainListForCommandId,
  type ListCommandFetchContext,
  type ListCommandId
} from "../../command-line/list-commands"
import {
  isBareDeviceScope,
  listPlanFromOpenPlainList
} from "../../command-line/list-commands/list-plan-from-ir"
import { segmentFailure, segmentSuccess } from "../../command-line/compound/classify-outcome"
import type { SegmentOutcome } from "../../command-line/compound/types"
import {
  saveDomPageActiveMode,
  settingTokenForDomPageActiveMode
} from "../../dom/page-active-setting"
import { parseBookmarkListLine } from "../../bookmark/bookmark-list-parse"
import { parseDomListLine } from "../../dom/dom-list-parse"
import { canScriptHttpHostPages } from "../../extension-permissions/http-host-access"
import { parseHistoryListLine } from "../../history/history-list-parse"
import { openPickerFromListResult } from "../../picker/open-from-list-result"
import { saveSnapshotFromTab } from "../../snapshot/snapshot-save-tab"
import { snapshotSaveLogLinesForResult } from "../../snapshot/snapshot-save-log-lines"
import { resolveSessionRowByDisplayName } from "../../session"
import { parseSnapshotSaveLine } from "../../snapshot/snapshot-save-input"
import { parseSearchListLine } from "../../search/search-list-parse"
import { parseTabsListLine } from "../../tabs/tabs-list-parse"
import { tDom } from "../../setting/i18n/ns/dom"
import { tCmd } from "../../setting/i18n/ns/cmd"
import { tError } from "../../setting/i18n/ns/error"
import { tCompound } from "../../setting/i18n/ns/compound"
import { passwordDialogueForOp } from "../../security/password-dialogue/password-runtime.ts"
import { tGroup } from "../../setting/i18n/ns/group"
import { tNav } from "../../setting/i18n/ns/nav"
import { tSearch } from "../../setting/i18n/ns/search"
import { tSession } from "../../setting/i18n/ns/session"
import { tBookmark } from "../../setting/i18n/ns/bookmark"
import { tHistory } from "../../setting/i18n/ns/history"
import { tSetting } from "../../setting/i18n/ns/setting"
import { tShell } from "../../setting/i18n/ns/shell"
import { tTabs } from "../../setting/i18n/ns/tabs"
import { tTranslate } from "../../setting/i18n/ns/translate"
import { tWindows } from "../../setting/i18n/ns/windows"
import { setWindowDisplayName } from "../../extension-storage/window-display-names"
import { translateOnLogLine } from "../../setting/i18n/resolvers"
import { closeTabPickerEngineForSession, openTabPickerEngineForSession } from "../../tabs/engine"
import { buildTabPickerRowsBundle, resolveInitialTabPickerHighlightIndex } from "../../tabs/picker-rows"
import {
  saveTabsPageActiveMode,
  settingTokenForPageActiveMode
} from "../../tabs/page-active-setting"
import {
  isBuiltInTranslatorSupported,
  pairIdFromSettingToken,
  saveTranslateEnabled,
  saveTranslatePair,
  settingTokenForPairId,
  type TranslationPairId
} from "../../translate"
import type { UiActionIR } from "../../dispatch/ui-action-types"
import type { UiLocale } from "../../setting/locale"
import type { NavRemoteTarget } from "../../nav/nav-tab-driver"
import { checkRemoteNavTab } from "../../nav/nav-remote-tab-check"
import { loadRemoteNavSettings, saveRemoteNavAccept } from "../../sync/bus/remote-nav-settings"
import { reannouncePeerCompat } from "../../sync/compat/install-peer-compat"
import { runAuditCommand, runPeerGrantCommand } from "../../security/index.ts"
import {
  applySyncUiLog,
  runSyncAccept,
  runSyncAnswer,
  runSyncMembers,
  runSyncOffer,
  runSyncOpen,
  runSyncPair,
  runSyncPing,
  runSyncStatus,
  syncUiSegmentOutcome
} from "../../sync/facade/apply-sync-ui"
import { syncDialogueFor } from "../../sync/dialogue/sync-dialogue-runtime.ts"
import { activateModeToolbar, deactivateModeToolbar } from "../mode-toolbar-order"
import { mountTabPickerLoadingColumn } from "./command-dispatch/open-tab-picker-column"
import { beginNavConfirmClose } from "./command-dispatch/handle-nav-confirm-close"
import {
  clearPrompt,
  recordCommandHistory,
  setContinuationPrompt,
  type CommandDispatchContext
} from "./command-dispatch/types"
import { parseNavConfirmCloseTarget } from "../../nav/nav-confirm-close"
import { runJumpTargetAction } from "../../command-line/pipe/consumers/jump-from-stream"
import {
  applySettingCancelCui,
  applySettingSaveCui,
  applySettingSetCui
} from "../../setting/setting-cui-apply"
import type { UiSettings } from "../../setting/settings.ts"
import {
  runSettingBgImportCui,
  runSettingExportCui,
  runSettingImportCui,
  runSettingPickDirCui,
  runSettingReloadCui,
  runSettingResetDefaultCui,
  runSettingRestoreSetupCui,
  runSettingSnapshotPickDirCui,
  runSettingSnapshotStorageCui,
  runSettingStorageCui,
  type SettingCuiOpResult
} from "../../setting/setting-cui-ops.ts"
import { expandSyncLogLines } from "../../sync/facade/expand-sync-log.ts"
import {
  exportBookmarkBackup,
  restoreBookmarksFromFile
} from "../../backup/bookmark-backup.ts"
import {
  exportHistoryBackup,
  restoreHistoryFromFile
} from "../../backup/history-backup.ts"
import { importRemoteBookmarks } from "../../sync/bus/send-remote-bookmarks-import.ts"
import { getSyncService } from "../../sync/facade/sync-service.ts"

function finishCommand(ctx: CommandDispatchContext): void {
  ctx.deps.appendCommandToHistory(ctx.trimmed)
  clearPrompt(ctx.deps)
  recordCommandHistory(ctx.deps)
}

/** EN: `setting sync` master — missing/undefined normalizes to on. */
function isSyncMasterEnabled(ctx: CommandDispatchContext): boolean {
  return ctx.deps.uiSettings.sync !== false
}

/** EN: Refuse `sync -*` with guidance when Family sync master is off (§11.3c). */
function refuseSyncOff(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    await ctx.deps.appendLogLines([
      `> ${ctx.trimmed}`,
      tCmd("cmd.sync.error.syncOff", ctx.locale)
    ])
    ctx.deps.focusPrompt()
  })()
  return true
}

function syncOffSegment(ctx: CommandDispatchContext): SegmentOutcome {
  return segmentFailure("usage", [tCmd("cmd.sync.error.syncOff", ctx.locale)])
}

function recordOnly(ctx: CommandDispatchContext): void {
  ctx.deps.appendCommandToHistory(ctx.trimmed)
  recordCommandHistory(ctx.deps)
}

function listFetchContext(ctx: CommandDispatchContext): ListCommandFetchContext {
  return { locale: ctx.locale, deps: ctx.deps }
}

function parseListCommandId(raw: string): ListCommandId | null {
  if (
    raw === "tabs" ||
    raw === "dom" ||
    raw === "search" ||
    raw === "session" ||
    raw === "setting" ||
    raw === "bookmark" ||
    raw === "history"
  ) {
    return raw
  }
  return null
}

function resolveListLine(ctx: CommandDispatchContext, lineFromAction: string): string {
  if (lineFromAction.trim().length > 0) {
    return lineFromAction
  }
  return ctx.trimmed
}

type ListMatchResult =
  | { ok: true; match: unknown }
  | { ok: false; errorLine: string }

function buildPlainListMatch(listId: ListCommandId, line: string): ListMatchResult {
  switch (listId) {
    case "session":
    case "setting":
      return { ok: true, match: {} }
    case "tabs": {
      const parsed = parseTabsListLine(line)
      if (parsed === null) {
        return { ok: false, errorLine: line }
      }
      return { ok: true, match: { showUrl: parsed.showUrl, scope: parsed.scope } }
    }
    case "dom": {
      const parsed = parseDomListLine(line)
      if (parsed === null) {
        return { ok: false, errorLine: line }
      }
      return {
        ok: true,
        match: {
          flavor: parsed.flavor,
          pickerMode: parsed.pickerMode,
          showTag: parsed.showTag,
          pattern: parsed.pattern
        }
      }
    }
    case "search": {
      const parsed = parseSearchListLine(line)
      if (parsed === null) {
        return { ok: false, errorLine: line }
      }
      return {
        ok: true,
        match: {
          dispatchLine: parsed.dispatchLine,
          peerDispatchLine: parsed.peerDispatchLine,
          scope: parsed.scope
        }
      }
    }
    case "bookmark": {
      const parsed = parseBookmarkListLine(line)
      if (parsed === null) {
        return { ok: false, errorLine: line }
      }
      return { ok: true, match: { folderId: parsed.folderId, scope: parsed.scope } }
    }
    case "history": {
      const parsed = parseHistoryListLine(line)
      if (parsed === null) {
        return { ok: false, errorLine: line }
      }
      return { ok: true, match: { pattern: parsed.pattern, scope: parsed.scope } }
    }
    default: {
      const _exhaustive: never = listId
      return { ok: false, errorLine: String(_exhaustive) }
    }
  }
}

function buildPickerListMatch(
  listId: ListCommandId,
  line: string,
  showUrlRaw: string
): ListMatchResult {
  switch (listId) {
    case "session":
    case "setting":
      return { ok: true, match: {} }
    case "tabs": {
      const parsed = parseTabsListLine(line)
      if (parsed !== null) {
        return {
          ok: true,
          match: {
            showUrl: showUrlRaw === "true" || parsed.showUrl,
            scope: parsed.scope
          }
        }
      }
      return { ok: true, match: { showUrl: showUrlRaw === "true", scope: { kind: "local" } } }
    }
    case "dom": {
      const parsed = parseDomListLine(line)
      if (parsed === null) {
        return { ok: false, errorLine: line }
      }
      return {
        ok: true,
        match: {
          flavor: parsed.flavor,
          pickerMode: parsed.pickerMode,
          showTag: parsed.showTag,
          pattern: parsed.pattern
        }
      }
    }
    case "search": {
      const parsed = parseSearchListLine(line)
      if (parsed === null) {
        return { ok: false, errorLine: line }
      }
      return {
        ok: true,
        match: {
          dispatchLine: parsed.dispatchLine,
          peerDispatchLine: parsed.peerDispatchLine,
          scope: parsed.scope
        }
      }
    }
    case "bookmark": {
      const parsed = parseBookmarkListLine(line)
      if (parsed === null) {
        return { ok: false, errorLine: line }
      }
      return { ok: true, match: { folderId: parsed.folderId, scope: parsed.scope } }
    }
    case "history": {
      const parsed = parseHistoryListLine(line)
      if (parsed === null) {
        return { ok: false, errorLine: line }
      }
      return { ok: true, match: { pattern: parsed.pattern, scope: parsed.scope } }
    }
    default: {
      const _exhaustive: never = listId
      return { ok: false, errorLine: String(_exhaustive) }
    }
  }
}

/** Apply opaque UiActionIR from WASM. Returns true if handled. */
export function applyUiAction(action: UiActionIR, ctx: CommandDispatchContext): boolean {
  switch (action.kind) {
    case "picker_pass":
      return false
    case "show_help":
      return applyShowHelp(ctx)
    case "nav_arm":
      return applyNavArm(ctx)
    case "nav_arm_remote":
      return applyNavArmRemote(ctx, action.device_id, action.tab_id)
    case "nav_disarm":
      return applyNavDisarm(ctx)
    case "nav_confirm_close":
      return applyNavConfirmClose(ctx, action.target)
    case "open_plain_list":
      return applyOpenPlainList(ctx, action)
    case "open_picker":
      return applyOpenPicker(ctx, action)
    case "close_picker":
      return applyClosePicker(ctx, action.slot)
    case "continuation_prompt":
      return applyContinuationPrompt(ctx, action.prefix)
    case "session_switch":
      return applySessionSwitch(ctx, action.name)
    case "session_setting_name":
      return applySessionSettingName(ctx, action.name)
    case "group_new_from_selection":
      return applyGroupNewFromSelection(ctx)
    case "set_mode":
      return applySetMode(ctx, action.feature_id, action.mode)
    case "snapshot_save":
      return applySnapshotSave(ctx, action.line)
    case "sync_setup":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncSetup(ctx)
    case "sync_status":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncStatus(ctx)
    case "sync_pair":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncPair(ctx, action.invite)
    case "sync_members":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncMembers(ctx)
    case "sync_connect":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncConnect(ctx, action.device_id)
    case "sync_offer":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncOffer(ctx)
    case "sync_answer":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncAnswer(ctx, action.code)
    case "sync_accept":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncAccept(ctx, action.code)
    case "sync_open":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncOpen(ctx, action.device_id, action.payload)
    case "sync_ping":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncPing(ctx, action.device_id)
    case "jump_target":
      return applyJumpTarget(ctx, action)
    case "setting_save":
      return applySettingSave(ctx)
    case "setting_cancel":
      return applySettingCancel(ctx)
    case "setting_set":
      return applySettingSet(ctx, action.key, action.value)
    case "setting_export":
      return applySettingExport(ctx)
    case "setting_import":
      return applySettingImport(ctx)
    case "setting_bg_import":
      return applySettingBgImport(ctx, action.layer)
    case "setting_reset_default":
      return applySettingResetDefault(ctx)
    case "setting_restore_setup":
      return applySettingRestoreSetup(ctx)
    case "setting_storage":
      return applySettingStorage(ctx, action.mode)
    case "setting_pick_dir":
      return applySettingPickDir(ctx)
    case "setting_reload":
      return applySettingReload(ctx)
    case "setting_snapshot_storage":
      return applySettingSnapshotStorage(ctx, action.mode)
    case "setting_snapshot_pick_dir":
      return applySettingSnapshotPickDir(ctx)
    case "sync_setname":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncSetname(ctx, action.name)
    case "password_op":
      return applyPasswordOp(ctx, action.op, action.minutes)
    case "sync_peer_grant":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncPeerGrant(ctx, action.device_id, action.action, action.kinds)
    case "sync_audit":
      return applySyncAudit(ctx)
    case "sync_bookmark_send":
      if (!isSyncMasterEnabled(ctx)) {
        return refuseSyncOff(ctx)
      }
      return applySyncBookmarkSend(ctx, action.device_id, action.mode, action.payload)
    case "bookmark_backup":
      return applyBookmarkBackup(ctx)
    case "bookmark_restore":
      return applyBookmarkRestore(ctx, action.as_bookmarks)
    case "history_backup":
      return applyHistoryBackup(ctx)
    case "history_restore":
      return applyHistoryRestore(ctx, action.as_bookmarks)
    case "window_rename":
      return applyWindowRename(ctx, action.window_id, action.name)
    default: {
      const _exhaustive: never = action
      return _exhaustive
    }
  }
}

/** EN: Compound segment path — async outcome with stdout lines (no `> segment` prefix). */
export async function applyUiActionForSegment(
  action: UiActionIR,
  ctx: CommandDispatchContext
): Promise<SegmentOutcome | null> {
  if (action.kind === "picker_pass") {
    return null
  }

  switch (action.kind) {
    case "show_help":
      return segmentSuccess(buildHelpLines(ctx.deps.uiSettings.locale))
    case "nav_arm":
      return applyNavArmSegment(ctx)
    case "nav_arm_remote":
      return applyNavArmRemoteSegment(ctx, action.device_id, action.tab_id)
    case "nav_disarm":
      return applyNavDisarmSegment(ctx)
    case "nav_confirm_close":
      return segmentFailure("interactive", [tCmd("cmd.nav.confirm.compoundBlocked", ctx.locale)])
    case "open_plain_list":
      return applyOpenPlainListSegment(ctx, action)
    case "open_picker":
      return applyOpenPickerSegment(ctx, action)
    case "close_picker":
      return applyClosePickerSegment(ctx, action.slot)
    case "continuation_prompt":
      return segmentFailure("continuation", [`continuation required: ${ctx.trimmed}`])
    case "session_switch":
      return applySessionSwitchSegment(ctx, action.name)
    case "session_setting_name":
      return applySessionSettingNameSegment(ctx, action.name)
    case "group_new_from_selection":
      return applyGroupNewSegment(ctx)
    case "set_mode":
      return applySetModeSegment(ctx, action.feature_id, action.mode)
    case "snapshot_save":
      return applySnapshotSaveSegment(ctx, action.line)
    case "sync_setup":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return segmentFailure("interactive", [tCmd("cmd.sync.setup.compoundBlocked", ctx.locale)])
    case "sync_status":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return segmentSuccess(await runSyncStatus(ctx.locale))
    case "sync_pair":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return syncUiSegmentOutcome(ctx.locale, () => runSyncPair(action.invite))
    case "sync_members":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return syncUiSegmentOutcome(ctx.locale, () => runSyncMembers())
    case "sync_connect":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return segmentFailure("interactive", [tCmd("cmd.sync.connect.compoundBlocked", ctx.locale)])
    case "sync_offer":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return syncUiSegmentOutcome(ctx.locale, () => runSyncOffer())
    case "sync_answer":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return syncUiSegmentOutcome(ctx.locale, () => runSyncAnswer(action.code))
    case "sync_accept":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return syncUiSegmentOutcome(ctx.locale, () => runSyncAccept(action.code))
    case "sync_open":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return syncUiSegmentOutcome(ctx.locale, () =>
        runSyncOpen(action.device_id, action.payload)
      )
    case "sync_ping":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return syncUiSegmentOutcome(ctx.locale, () => runSyncPing(action.device_id))
    case "jump_target":
      return runJumpTargetAction({
        tabId: action.tab_id,
        path: action.path,
        needle: action.needle,
        line: action.line,
        matchIndex: action.match_index,
        url: action.url,
        activateLink: action.activate_link === 1,
        locale: ctx.locale
      })
    case "setting_save":
      return applySettingSaveSegment(ctx)
    case "setting_cancel":
      return applySettingCancelSegment(ctx)
    case "setting_set":
      return applySettingSetSegment(ctx, action.key, action.value)
    case "setting_export":
      return applySettingExportSegment(ctx)
    case "setting_import":
      return applySettingImportSegment(ctx)
    case "setting_bg_import":
      return applySettingBgImportSegment(ctx, action.layer)
    case "setting_reset_default":
      return applySettingResetDefaultSegment(ctx)
    case "setting_restore_setup":
      return applySettingRestoreSetupSegment(ctx)
    case "setting_storage":
      return applySettingStorageSegment(ctx, action.mode)
    case "setting_pick_dir":
      return applySettingPickDirSegment(ctx)
    case "setting_reload":
      return applySettingReloadSegment(ctx)
    case "setting_snapshot_storage":
      return applySettingSnapshotStorageSegment(ctx, action.mode)
    case "setting_snapshot_pick_dir":
      return applySettingSnapshotPickDirSegment(ctx)
    case "sync_setname":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return applySyncSetnameSegment(ctx, action.name)
    case "password_op":
      return applyPasswordOpSegment(ctx, action.op, action.minutes)
    case "sync_peer_grant":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return syncUiSegmentOutcome(ctx.locale, () =>
        runPeerGrantCommand(action.device_id, action.action, action.kinds, ctx.locale)
      )
    case "sync_audit":
      return syncUiSegmentOutcome(ctx.locale, () => runAuditCommand(ctx.locale))
    case "sync_bookmark_send":
      if (!isSyncMasterEnabled(ctx)) {
        return syncOffSegment(ctx)
      }
      return applySyncBookmarkSendSegment(ctx, action.device_id, action.mode, action.payload)
    case "bookmark_backup":
      return applyBookmarkBackupSegment(ctx)
    case "bookmark_restore":
      return applyBookmarkRestoreSegment(ctx, action.as_bookmarks)
    case "history_backup":
      return applyHistoryBackupSegment(ctx)
    case "history_restore":
      return applyHistoryRestoreSegment(ctx, action.as_bookmarks)
    case "window_rename":
      return applyWindowRenameSegment(ctx, action.window_id, action.name)
    default: {
      const _exhaustive: never = action
      return _exhaustive
    }
  }
}

function applyJumpTarget(
  ctx: CommandDispatchContext,
  action: Extract<UiActionIR, { kind: "jump_target" }>
): boolean {
  finishCommand(ctx)
  void (async () => {
    const outcome = await runJumpTargetAction({
      tabId: action.tab_id,
      path: action.path,
      needle: action.needle,
      line: action.line,
      matchIndex: action.match_index,
      url: action.url,
      activateLink: action.activate_link === 1,
      locale: ctx.locale
    })
    const lines = [...outcome.stdout, ...outcome.stderr]
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

function applySettingSave(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await applySettingSaveCui(
      ctx.deps.settingListPickerRef.current,
      ctx.locale,
      ctx.deps.replaceUiSettingsState,
      (locale) => tSetting("setting.picker.closed", locale),
      (locale) => tSetting("setting.storage.externalWriteFailed", locale)
    )
    ctx.deps.closeSettingPickerColumn()
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingSaveSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  const result = await applySettingSaveCui(
    ctx.deps.settingListPickerRef.current,
    ctx.locale,
    ctx.deps.replaceUiSettingsState,
    (locale) => tSetting("setting.picker.closed", locale),
    (locale) => tSetting("setting.storage.externalWriteFailed", locale)
  )
  ctx.deps.closeSettingPickerColumn()
  return segmentSuccess(result.lines)
}

function applySettingCancel(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  const result = applySettingCancelCui(
    ctx.deps.settingListPickerRef.current,
    tSetting("setting.picker.closed", ctx.locale)
  )
  ctx.deps.closeSettingPickerColumn()
  void ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
  ctx.deps.focusPrompt()
  return true
}

async function applySettingCancelSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  const result = applySettingCancelCui(
    ctx.deps.settingListPickerRef.current,
    tSetting("setting.picker.closed", ctx.locale)
  )
  ctx.deps.closeSettingPickerColumn()
  return segmentSuccess(result.lines)
}

async function maybeDisconnectPeersAfterSyncOff(
  prevSyncOn: boolean,
  next: UiSettings | undefined,
  locale: CommandDispatchContext["locale"]
): Promise<string[]> {
  if (!prevSyncOn || next === undefined || next.sync !== false) {
    return []
  }
  const { closed } = await getSyncService().disconnectAllPeers()
  return [
    tSetting("setting.sync.disconnectedPeers", locale, { count: String(closed) })
  ]
}

function applySettingSet(
  ctx: CommandDispatchContext,
  key: string,
  value: string
): boolean {
  finishCommand(ctx)
  void (async () => {
    const prevSyncOn = ctx.deps.uiSettings.sync !== false
    const result = await applySettingSetCui(
      ctx.deps.settingListPickerRef.current,
      ctx.deps.uiSettings,
      key,
      value,
      ctx.deps.replaceUiSettingsState,
      tSetting("setting.cui.setUnknown", ctx.locale, { key }),
      tSetting("setting.cui.setApplied", ctx.locale, { key, value }),
      tSetting("setting.storage.externalWriteFailed", ctx.locale)
    )
    if (result.ok && result.nextDraft) {
      ctx.deps.setSettingListPicker(ctx.deps.sessionId, result.nextDraft)
    }
    const disconnectLines = result.ok
      ? await maybeDisconnectPeersAfterSyncOff(prevSyncOn, result.settings, ctx.locale)
      : []
    await ctx.deps.appendLogLines([
      `> ${ctx.trimmed}`,
      ...result.lines,
      ...disconnectLines
    ])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingSetSegment(
  ctx: CommandDispatchContext,
  key: string,
  value: string
): Promise<SegmentOutcome> {
  const prevSyncOn = ctx.deps.uiSettings.sync !== false
  const result = await applySettingSetCui(
    ctx.deps.settingListPickerRef.current,
    ctx.deps.uiSettings,
    key,
    value,
    ctx.deps.replaceUiSettingsState,
    tSetting("setting.cui.setUnknown", ctx.locale, { key }),
    tSetting("setting.cui.setApplied", ctx.locale, { key, value }),
    tSetting("setting.storage.externalWriteFailed", ctx.locale)
  )
  if (!result.ok) {
    return segmentFailure("usage", result.lines)
  }
  if (result.nextDraft) {
    ctx.deps.setSettingListPicker(ctx.deps.sessionId, result.nextDraft)
  }
  const disconnectLines = await maybeDisconnectPeersAfterSyncOff(
    prevSyncOn,
    result.settings,
    ctx.locale
  )
  return segmentSuccess([...result.lines, ...disconnectLines])
}

function applySettingOpDraft(ctx: CommandDispatchContext, result: SettingCuiOpResult): void {
  if (result.nextDraft) {
    ctx.deps.setSettingListPicker(ctx.deps.sessionId, result.nextDraft)
  }
}

function applySettingExport(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingExportCui(ctx.deps.uiSettings, ctx.locale)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingExportSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  const result = await runSettingExportCui(ctx.deps.uiSettings, ctx.locale)
  return segmentSuccess(result.lines)
}

function applySettingImport(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingImportCui(
      ctx.deps.settingListPickerRef.current,
      ctx.deps.replaceUiSettingsState,
      ctx.locale
    )
    applySettingOpDraft(ctx, result)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingImportSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  const result = await runSettingImportCui(
    ctx.deps.settingListPickerRef.current,
    ctx.deps.replaceUiSettingsState,
    ctx.locale
  )
  applySettingOpDraft(ctx, result)
  return segmentSuccess(result.lines)
}

function applySettingBgImport(ctx: CommandDispatchContext, layer: string): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingBgImportCui(
      ctx.deps.settingListPickerRef.current,
      ctx.deps.uiSettings,
      layer,
      ctx.deps.replaceUiSettingsState,
      ctx.locale
    )
    applySettingOpDraft(ctx, result)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingBgImportSegment(
  ctx: CommandDispatchContext,
  layer: string
): Promise<SegmentOutcome> {
  const result = await runSettingBgImportCui(
    ctx.deps.settingListPickerRef.current,
    ctx.deps.uiSettings,
    layer,
    ctx.deps.replaceUiSettingsState,
    ctx.locale
  )
  applySettingOpDraft(ctx, result)
  return segmentSuccess(result.lines)
}

function applySettingResetDefault(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingResetDefaultCui(
      ctx.deps.settingListPickerRef.current,
      ctx.deps.uiSettings,
      ctx.deps.replaceUiSettingsState,
      ctx.locale
    )
    applySettingOpDraft(ctx, result)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingResetDefaultSegment(
  ctx: CommandDispatchContext
): Promise<SegmentOutcome> {
  const result = await runSettingResetDefaultCui(
    ctx.deps.settingListPickerRef.current,
    ctx.deps.uiSettings,
    ctx.deps.replaceUiSettingsState,
    ctx.locale
  )
  applySettingOpDraft(ctx, result)
  return segmentSuccess(result.lines)
}

function applySettingRestoreSetup(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingRestoreSetupCui(
      ctx.deps.settingListPickerRef.current,
      ctx.deps.replaceUiSettingsState,
      ctx.locale
    )
    applySettingOpDraft(ctx, result)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingRestoreSetupSegment(
  ctx: CommandDispatchContext
): Promise<SegmentOutcome> {
  const result = await runSettingRestoreSetupCui(
    ctx.deps.settingListPickerRef.current,
    ctx.deps.replaceUiSettingsState,
    ctx.locale
  )
  applySettingOpDraft(ctx, result)
  return segmentSuccess(result.lines)
}

function applySettingStorage(ctx: CommandDispatchContext, mode: string): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingStorageCui(
      ctx.deps.settingListPickerRef.current,
      mode,
      ctx.deps.replaceUiSettingsState,
      ctx.locale
    )
    applySettingOpDraft(ctx, result)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingStorageSegment(
  ctx: CommandDispatchContext,
  mode: string
): Promise<SegmentOutcome> {
  const result = await runSettingStorageCui(
    ctx.deps.settingListPickerRef.current,
    mode,
    ctx.deps.replaceUiSettingsState,
    ctx.locale
  )
  applySettingOpDraft(ctx, result)
  return segmentSuccess(result.lines)
}

function applySettingPickDir(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingPickDirCui(ctx.locale)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingPickDirSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  const result = await runSettingPickDirCui(ctx.locale)
  return segmentSuccess(result.lines)
}

function applySettingReload(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingReloadCui(
      ctx.deps.settingListPickerRef.current,
      ctx.deps.replaceUiSettingsState,
      ctx.locale
    )
    applySettingOpDraft(ctx, result)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingReloadSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  const result = await runSettingReloadCui(
    ctx.deps.settingListPickerRef.current,
    ctx.deps.replaceUiSettingsState,
    ctx.locale
  )
  applySettingOpDraft(ctx, result)
  return segmentSuccess(result.lines)
}

function applySettingSnapshotStorage(ctx: CommandDispatchContext, mode: string): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingSnapshotStorageCui(
      ctx.deps.settingListPickerRef.current,
      mode,
      ctx.locale
    )
    applySettingOpDraft(ctx, result)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingSnapshotStorageSegment(
  ctx: CommandDispatchContext,
  mode: string
): Promise<SegmentOutcome> {
  const result = await runSettingSnapshotStorageCui(
    ctx.deps.settingListPickerRef.current,
    mode,
    ctx.locale
  )
  applySettingOpDraft(ctx, result)
  return segmentSuccess(result.lines)
}

function applySettingSnapshotPickDir(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runSettingSnapshotPickDirCui(ctx.locale)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySettingSnapshotPickDirSegment(
  ctx: CommandDispatchContext
): Promise<SegmentOutcome> {
  const result = await runSettingSnapshotPickDirCui(ctx.locale)
  return segmentSuccess(result.lines)
}

function applySyncSetname(ctx: CommandDispatchContext, name: string): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await getSyncService().setDisplayName(name)
    await ctx.deps.appendLogLines([
      `> ${ctx.trimmed}`,
      ...expandSyncLogLines(result.lines, ctx.locale)
    ])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySyncSetnameSegment(
  ctx: CommandDispatchContext,
  name: string
): Promise<SegmentOutcome> {
  const result = await getSyncService().setDisplayName(name)
  return segmentSuccess(expandSyncLogLines(result.lines, ctx.locale))
}

/**
 * EN: `password -…` (todo §37): start the dialogue; passwords are typed later in the secret field.
 * JA: `password -…`（todo §37）。対話を始める。パスワードはこの後の秘密入力欄で入力する。
 */
function applyPasswordOp(ctx: CommandDispatchContext, op: string, minutes: string): boolean {
  finishCommand(ctx)
  const flow = passwordDialogueForOp(op, minutes, ctx.locale)
  if (flow === null) {
    void ctx.deps.appendLogLines([
      `> ${ctx.trimmed}`,
      tError("error.dispatchFailed", ctx.locale, { message: `invalid password op: ${op}` })
    ])
    ctx.deps.focusPrompt()
    return true
  }
  void ctx.deps.appendLogLines([`> ${ctx.trimmed}`])
  ctx.deps.startDialogue(flow)
  return true
}

/** EN: In compound lines only `-status` / `-lock` run (one turn); every dialogue is refused. */
async function applyPasswordOpSegment(
  ctx: CommandDispatchContext,
  op: string,
  minutes: string
): Promise<SegmentOutcome> {
  if (op !== "status" && op !== "lock") {
    return segmentFailure("interactive", [tCompound("compound.error.interactive", ctx.locale)])
  }
  const flow = passwordDialogueForOp(op, minutes, ctx.locale)
  if (flow === null) {
    return segmentFailure("runtime", [`invalid password op: ${op}`])
  }
  try {
    const turn = await flow.start()
    return turn.ok ? segmentSuccess(turn.lines) : segmentFailure("runtime", turn.lines)
  } finally {
    flow.dispose()
  }
}

function applySyncAudit(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runAuditCommand(ctx.locale)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

function applySyncPeerGrant(
  ctx: CommandDispatchContext,
  deviceId: string,
  action: string,
  kinds: string
): boolean {
  finishCommand(ctx)
  void (async () => {
    const result = await runPeerGrantCommand(deviceId, action, kinds, ctx.locale)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...result.lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

function syncSink(ctx: CommandDispatchContext) {
  return {
    locale: ctx.locale,
    appendLogLines: ctx.deps.appendLogLines,
    focusPrompt: ctx.deps.focusPrompt
  }
}

function applySyncSetup(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void ctx.deps.appendLogLines([`> ${ctx.trimmed}`])
  ctx.deps.startDialogue(syncDialogueFor({ kind: "setup" }, ctx.locale))
  return true
}

function applySyncStatus(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const lines = await runSyncStatus(ctx.locale)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, ...lines])
    ctx.deps.focusPrompt()
  })()
  return true
}

function applySyncPair(ctx: CommandDispatchContext, invite: string): boolean {
  finishCommand(ctx)
  void applySyncUiLog(syncSink(ctx), ctx.trimmed, () => runSyncPair(invite))
  return true
}

function applySyncMembers(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void applySyncUiLog(syncSink(ctx), ctx.trimmed, () => runSyncMembers())
  return true
}

function applySyncConnect(ctx: CommandDispatchContext, deviceId: string): boolean {
  finishCommand(ctx)
  void ctx.deps.appendLogLines([`> ${ctx.trimmed}`])
  ctx.deps.startDialogue(syncDialogueFor({ kind: "connect", deviceId }, ctx.locale))
  return true
}

function applySyncOffer(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void applySyncUiLog(syncSink(ctx), ctx.trimmed, () => runSyncOffer())
  return true
}

function applySyncAnswer(ctx: CommandDispatchContext, code: string): boolean {
  finishCommand(ctx)
  void applySyncUiLog(syncSink(ctx), ctx.trimmed, () => runSyncAnswer(code))
  return true
}

function applySyncAccept(ctx: CommandDispatchContext, code: string): boolean {
  finishCommand(ctx)
  void applySyncUiLog(syncSink(ctx), ctx.trimmed, () => runSyncAccept(code))
  return true
}

function applySyncOpen(
  ctx: CommandDispatchContext,
  deviceId: string,
  payload: string
): boolean {
  finishCommand(ctx)
  void applySyncUiLog(syncSink(ctx), ctx.trimmed, () => runSyncOpen(deviceId, payload))
  return true
}

function applySyncPing(ctx: CommandDispatchContext, deviceId: string): boolean {
  finishCommand(ctx)
  void applySyncUiLog(syncSink(ctx), ctx.trimmed, () => runSyncPing(deviceId))
  return true
}

function applyShowHelp(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    await ctx.deps.appendLogLines([
      `> ${ctx.trimmed}`,
      ...buildHelpLines(ctx.deps.uiSettings.locale)
    ])
    ctx.deps.focusPrompt()
  })()
  return true
}

/** EN: Switching nav target (local ↔ remote, or remote peer) tears down the previous overlay. */
async function switchNavTarget(
  ctx: CommandDispatchContext,
  target: NavRemoteTarget | null
): Promise<void> {
  const current = ctx.deps.navRemoteTargetRef.current
  const same =
    (current === null && target === null) ||
    (current !== null &&
      target !== null &&
      current.deviceId === target.deviceId &&
      current.tabId === target.tabId)
  if (!same && ctx.deps.navArmedRef.current) {
    await ctx.deps.teardownNav()
  }
  ctx.deps.setNavRemoteTarget(target)
}

function applyNavArmRemote(
  ctx: CommandDispatchContext,
  deviceId: string,
  tabId: number
): boolean {
  finishCommand(ctx)
  void (async () => {
    await switchNavTarget(ctx, { deviceId, tabId })
    ctx.deps.setNavArmed(true)
    ctx.deps.setNavActive(false)
    ctx.deps.setModeToolbarOrder((prev) => activateModeToolbar(prev, "nav"))
    const tabLines = await checkRemoteNavTab(deviceId, tabId, ctx.locale)
    await ctx.deps.appendLogLines([
      `> ${ctx.trimmed}`,
      tNav("nav.remote.armedLog", ctx.locale, { device: deviceId, tabId: String(tabId) }),
      ...tabLines
    ])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyNavArmRemoteSegment(
  ctx: CommandDispatchContext,
  deviceId: string,
  tabId: number
): Promise<SegmentOutcome> {
  await switchNavTarget(ctx, { deviceId, tabId })
  ctx.deps.setNavArmed(true)
  ctx.deps.setNavActive(false)
  ctx.deps.setModeToolbarOrder((prev) => activateModeToolbar(prev, "nav"))
  const tabLines = await checkRemoteNavTab(deviceId, tabId, ctx.locale)
  return segmentSuccess([
    tNav("nav.remote.armedLog", ctx.locale, { device: deviceId, tabId: String(tabId) }),
    ...tabLines
  ])
}

function applyNavArm(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void switchNavTarget(ctx, null)
  ctx.deps.setNavArmed(true)
  ctx.deps.setNavActive(false)
  ctx.deps.setModeToolbarOrder((prev) => activateModeToolbar(prev, "nav"))
  void (async () => {
    const canPage = await canScriptHttpHostPages()
    const logLines = [`> ${ctx.trimmed}`, tNav("nav.armedLog", ctx.locale)]
    if (!canPage) {
      logLines.push(tNav("nav.hostAccessWarning", ctx.locale))
    }
    await ctx.deps.appendLogLines(logLines)
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyNavArmSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  await switchNavTarget(ctx, null)
  ctx.deps.setNavArmed(true)
  ctx.deps.setNavActive(false)
  ctx.deps.setModeToolbarOrder((prev) => activateModeToolbar(prev, "nav"))
  const canPage = await canScriptHttpHostPages()
  const lines = [tNav("nav.armedLog", ctx.locale)]
  if (!canPage) {
    lines.push(tNav("nav.hostAccessWarning", ctx.locale))
  }
  return segmentSuccess(lines)
}

function applyNavDisarm(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const logLines = [`> ${ctx.trimmed}`]
    if (ctx.deps.navActiveRef.current) {
      logLines.push(tNav("nav.exitActiveError", ctx.locale))
    } else if (!ctx.deps.navArmedRef.current) {
      logLines.push(tNav("nav.notArmed", ctx.locale))
    } else {
      await ctx.deps.teardownNav()
      ctx.deps.navPositionsRef.current = {}
      ctx.deps.setNavRemoteTarget(null)
      ctx.deps.setNavArmed(false)
      ctx.deps.setNavActive(false)
      ctx.deps.setModeToolbarOrder((prev) => deactivateModeToolbar(prev, "nav"))
      logLines.push(tNav("nav.disarmed", ctx.locale))
    }
    await ctx.deps.appendLogLines(logLines)
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyNavDisarmSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  if (ctx.deps.navActiveRef.current) {
    return segmentFailure("runtime", [tNav("nav.exitActiveError", ctx.locale)])
  }
  if (!ctx.deps.navArmedRef.current) {
    return segmentSuccess([tNav("nav.notArmed", ctx.locale)])
  }
  await ctx.deps.teardownNav()
  ctx.deps.navPositionsRef.current = {}
  ctx.deps.setNavRemoteTarget(null)
  ctx.deps.setNavArmed(false)
  ctx.deps.setNavActive(false)
  ctx.deps.setModeToolbarOrder((prev) => deactivateModeToolbar(prev, "nav"))
  return segmentSuccess([tNav("nav.disarmed", ctx.locale)])
}

function applyNavConfirmClose(ctx: CommandDispatchContext, targetRaw: string): boolean {
  const target = parseNavConfirmCloseTarget(targetRaw)
  if (!target) {
    return false
  }
  beginNavConfirmClose(ctx, target)
  return true
}

function applyTutorialMode(ctx: CommandDispatchContext, modeRaw: string): boolean {
  if (modeRaw === "start") {
    finishCommand(ctx)
    ctx.deps.startTutorial()
    void ctx.deps.appendLogLines([`> ${ctx.trimmed}`, tCmd("cmd.tutorial.started", ctx.locale)])
    return true
  }
  if (modeRaw === "skip") {
    finishCommand(ctx)
    ctx.deps.skipTutorial()
    void ctx.deps.appendLogLines([`> ${ctx.trimmed}`, tCmd("cmd.tutorial.skipped", ctx.locale)])
    return true
  }
  return false
}

function applySetMode(ctx: CommandDispatchContext, featureId: string, modeRaw: string): boolean {
  switch (featureId) {
    case "tabs":
      return applyTabsSetting(ctx, modeRaw)
    case "dom":
      return applyDomSetting(ctx, modeRaw)
    case "translate":
      if (modeRaw === "on") {
        return applyTranslateOn(ctx)
      }
      if (modeRaw === "off") {
        return applyTranslateOff(ctx)
      }
      if (modeRaw === "ja-en" || modeRaw === "en-ja") {
        return applyTranslateSetting(ctx, modeRaw)
      }
      return false
    case "tutorial":
      return applyTutorialMode(ctx, modeRaw)
    case "sync_remote_nav":
      return applySyncRemoteNav(ctx, modeRaw)
    default:
      return false
  }
}

function syncRemoteNavMode(modeRaw: string): "on" | "off" | "status" | null {
  if (modeRaw === "on" || modeRaw === "off" || modeRaw === "status") {
    return modeRaw
  }
  return null
}

/** EN: Persist (unless status) and return the log line; re-announces capabilities on change. */
async function runSyncRemoteNav(
  mode: "on" | "off" | "status",
  locale: UiLocale
): Promise<string> {
  let accept: boolean
  if (mode === "status") {
    accept = (await loadRemoteNavSettings()).accept
  } else {
    accept = mode === "on"
    await saveRemoteNavAccept(accept)
    await reannouncePeerCompat()
  }
  return tCmd(accept ? "cmd.sync.remoteNav.on" : "cmd.sync.remoteNav.off", locale)
}

function applySyncRemoteNav(ctx: CommandDispatchContext, modeRaw: string): boolean {
  const mode = syncRemoteNavMode(modeRaw)
  if (mode === null) {
    return false
  }
  finishCommand(ctx)
  ctx.deps.lineRef.current = ""
  void (async () => {
    const line = await runSyncRemoteNav(mode, ctx.locale)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, line])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySyncRemoteNavSegment(
  ctx: CommandDispatchContext,
  modeRaw: string
): Promise<SegmentOutcome> {
  const mode = syncRemoteNavMode(modeRaw)
  if (mode === null) {
    return segmentFailure("usage", [tCmd("cmd.sync.error.remoteNavUsage", ctx.locale)])
  }
  return segmentSuccess([await runSyncRemoteNav(mode, ctx.locale)])
}

async function applySetModeSegment(
  ctx: CommandDispatchContext,
  featureId: string,
  modeRaw: string
): Promise<SegmentOutcome> {
  switch (featureId) {
    case "tabs":
      return applyTabsSettingSegment(ctx, modeRaw)
    case "dom":
      return applyDomSettingSegment(ctx, modeRaw)
    case "translate":
      if (modeRaw === "on") {
        return applyTranslateOnSegment(ctx)
      }
      if (modeRaw === "off") {
        return applyTranslateOffSegment(ctx)
      }
      if (modeRaw === "ja-en" || modeRaw === "en-ja") {
        return applyTranslateSettingSegment(ctx, modeRaw)
      }
      return segmentFailure("usage", [tError("error.generic", ctx.locale, { message: ctx.trimmed })])
    case "tutorial":
      return segmentFailure("usage", [tCmd("cmd.tutorial.usage.line1", ctx.locale)])
    case "sync_remote_nav":
      return applySyncRemoteNavSegment(ctx, modeRaw)
    default:
      return segmentFailure("usage", [tError("error.generic", ctx.locale, { message: ctx.trimmed })])
  }
}

function applyTabsSetting(ctx: CommandDispatchContext, modeRaw: string): boolean {
  const mode = modeRaw === "manual" ? "manual" : modeRaw === "auto" ? "auto" : null
  if (mode === null) {
    return false
  }
  finishCommand(ctx)
  ctx.deps.lineRef.current = ""
  void (async () => {
    await saveTabsPageActiveMode(mode)
    ctx.deps.setTabsPageActiveMode(mode)
    ctx.deps.tabsPageActiveModeRef.current = mode
    const token = settingTokenForPageActiveMode(mode)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, tTabs("tabs.pageActive.set", ctx.locale, { token })])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyTabsSettingSegment(
  ctx: CommandDispatchContext,
  modeRaw: string
): Promise<SegmentOutcome> {
  const mode = modeRaw === "manual" ? "manual" : modeRaw === "auto" ? "auto" : null
  if (mode === null) {
    return segmentFailure("usage", [tError("error.generic", ctx.locale, { message: ctx.trimmed })])
  }
  await saveTabsPageActiveMode(mode)
  ctx.deps.setTabsPageActiveMode(mode)
  ctx.deps.tabsPageActiveModeRef.current = mode
  const token = settingTokenForPageActiveMode(mode)
  return segmentSuccess([tTabs("tabs.pageActive.set", ctx.locale, { token })])
}

function applyDomSetting(ctx: CommandDispatchContext, modeRaw: string): boolean {
  const mode = modeRaw === "manual" ? "manual" : modeRaw === "auto" ? "auto" : null
  if (mode === null) {
    return false
  }
  finishCommand(ctx)
  ctx.deps.lineRef.current = ""
  void (async () => {
    await saveDomPageActiveMode(mode)
    ctx.deps.setDomPageActiveMode(mode)
    ctx.deps.domPageActiveModeRef.current = mode
    const token = settingTokenForDomPageActiveMode(mode)
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, tDom("dom.pageActive.set", ctx.locale, { token })])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyDomSettingSegment(
  ctx: CommandDispatchContext,
  modeRaw: string
): Promise<SegmentOutcome> {
  const mode = modeRaw === "manual" ? "manual" : modeRaw === "auto" ? "auto" : null
  if (mode === null) {
    return segmentFailure("usage", [tError("error.generic", ctx.locale, { message: ctx.trimmed })])
  }
  await saveDomPageActiveMode(mode)
  ctx.deps.setDomPageActiveMode(mode)
  ctx.deps.domPageActiveModeRef.current = mode
  const token = settingTokenForDomPageActiveMode(mode)
  return segmentSuccess([tDom("dom.pageActive.set", ctx.locale, { token })])
}

function applySessionSwitch(ctx: CommandDispatchContext, name: string): boolean {
  if (name.trim().length === 0) {
    ctx.deps.sessionListPickerDismissedRef.current = false
    ctx.deps.imeTokenPickerDismissedRef.current = false
    clearCandidateMenuSuppressedUntilTab()
    ctx.deps.syncImeTokenPicker(ctx.deps.lineRef.current, ctx.deps.lineRef.current.length)
    ctx.deps.focusPrompt()
    return true
  }

  finishCommand(ctx)
  const row = resolveSessionRowByDisplayName(ctx.deps.sessionListRows, name)
  void (async () => {
    const logLines = [`> ${ctx.trimmed}`]
    if (!row) {
      logLines.push(tSession("session.switch.notFound", ctx.locale, { name }))
    } else {
      logLines.push(tSession("session.switch.switched", ctx.locale, { name: row.displayName }))
      await ctx.deps.onActivateSession(row.sessionId)
    }
    await ctx.deps.appendLogLines(logLines)
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applySessionSwitchSegment(
  ctx: CommandDispatchContext,
  name: string
): Promise<SegmentOutcome> {
  if (name.trim().length === 0) {
    return segmentFailure("interactive", [tSession("session.switch.notFound", ctx.locale, { name: "" })])
  }
  const row = resolveSessionRowByDisplayName(ctx.deps.sessionListRows, name)
  if (!row) {
    return segmentFailure("runtime", [tSession("session.switch.notFound", ctx.locale, { name })])
  }
  await ctx.deps.onActivateSession(row.sessionId)
  return segmentSuccess([tSession("session.switch.switched", ctx.locale, { name: row.displayName })])
}

function applySessionSettingName(ctx: CommandDispatchContext, name: string): boolean {
  if (name.trim().length === 0) {
    ctx.deps.openSessionNameTyping(ctx.trimmed)
    return true
  }

  recordOnly(ctx)
  ctx.deps.saveSessionDisplayName(name, [`> ${ctx.trimmed}`])
  return true
}

function applyWindowRename(
  ctx: CommandDispatchContext,
  windowId: number,
  name: string
): boolean {
  if (!Number.isInteger(windowId) || windowId < 0) {
    void ctx.deps.appendLogLines([
      `> ${ctx.trimmed}`,
      tWindows("windows.rename.invalid", ctx.locale)
    ])
    finishCommand(ctx)
    return true
  }
  const trimmed = name.trim()
  void (async () => {
    try {
      await setWindowDisplayName(windowId, trimmed)
      await ctx.deps.appendLogLines([
        `> ${ctx.trimmed}`,
        tWindows("windows.rename.done", ctx.locale, {
          windowId: String(windowId),
          name: trimmed.length > 0 ? trimmed : "(cleared)"
        })
      ])
    } catch {
      await ctx.deps.appendLogLines([
        `> ${ctx.trimmed}`,
        tWindows("windows.rename.failed", ctx.locale, { windowId: String(windowId) })
      ])
    }
  })()
  finishCommand(ctx)
  return true
}

async function applyWindowRenameSegment(
  ctx: CommandDispatchContext,
  windowId: number,
  name: string
): Promise<SegmentOutcome> {
  if (!Number.isInteger(windowId) || windowId < 0) {
    return segmentFailure("usage", [tWindows("windows.rename.invalid", ctx.locale)])
  }
  const trimmed = name.trim()
  try {
    await setWindowDisplayName(windowId, trimmed)
    return segmentSuccess([
      tWindows("windows.rename.done", ctx.locale, {
        windowId: String(windowId),
        name: trimmed.length > 0 ? trimmed : "(cleared)"
      })
    ])
  } catch {
    return segmentFailure("runtime", [
      tWindows("windows.rename.failed", ctx.locale, { windowId: String(windowId) })
    ])
  }
}

async function applySessionSettingNameSegment(
  ctx: CommandDispatchContext,
  name: string
): Promise<SegmentOutcome> {
  if (name.trim().length === 0) {
    return segmentFailure("interactive", [tSession("session.settingName.invalid", ctx.locale)])
  }
  ctx.deps.saveSessionDisplayName(name, [])
  return segmentSuccess([tSession("session.settingName.saved", ctx.locale, { name })])
}

function applyGroupNewFromSelection(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  ctx.deps.setTabPicker(
    ctx.deps.sessionId,
    mountTabPickerLoadingColumn(ctx.deps.sessionId, false, "groupNew")
  )
  ctx.deps.setModeToolbarOrder((prev) => activateModeToolbar(prev, "tabs"))
  void (async () => {
    try {
      const { rows, lastNormalWindowId } = await buildTabPickerRowsBundle(
        false,
        ctx.deps.uiSettings.locale
      )
      const initialHi = resolveInitialTabPickerHighlightIndex(rows, lastNormalWindowId)
      ctx.deps.setTabPicker(
        ctx.deps.sessionId,
        openTabPickerEngineForSession(ctx.deps.sessionId, {
          rows,
          showUrl: false,
          initialHi,
          variant: "groupNew"
        })
      )
      ctx.deps.activatePaneFocus("tabs")
      void ctx.deps.appendLogLines([`> ${ctx.trimmed}`, tGroup("group.newPicker", ctx.locale)])
    } catch (e) {
      if (ctx.deps.tabPickerRef.current?.rows.length === 0) {
        closeTabPickerEngineForSession(ctx.deps.sessionId)
        ctx.deps.setTabPicker(ctx.deps.sessionId, null)
        ctx.deps.setModeToolbarOrder((prev) => deactivateModeToolbar(prev, "tabs"))
      }
      await ctx.deps.appendLogLines([
        `> ${ctx.trimmed}`,
        tError("error.generic", ctx.locale, {
          message: e instanceof Error ? e.message : String(e)
        })
      ])
    }
  })()
  return true
}

async function applyGroupNewSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  ctx.deps.setTabPicker(
    ctx.deps.sessionId,
    mountTabPickerLoadingColumn(ctx.deps.sessionId, false, "groupNew")
  )
  ctx.deps.setModeToolbarOrder((prev) => activateModeToolbar(prev, "tabs"))
  try {
    const { rows, lastNormalWindowId } = await buildTabPickerRowsBundle(
      false,
      ctx.deps.uiSettings.locale
    )
    const initialHi = resolveInitialTabPickerHighlightIndex(rows, lastNormalWindowId)
    ctx.deps.setTabPicker(
      ctx.deps.sessionId,
      openTabPickerEngineForSession(ctx.deps.sessionId, {
        rows,
        showUrl: false,
        initialHi,
        variant: "groupNew"
      })
    )
    ctx.deps.activatePaneFocus("tabs")
    return segmentSuccess([tGroup("group.newPicker", ctx.locale)])
  } catch (e) {
    if (ctx.deps.tabPickerRef.current?.rows.length === 0) {
      closeTabPickerEngineForSession(ctx.deps.sessionId)
      ctx.deps.setTabPicker(ctx.deps.sessionId, null)
      ctx.deps.setModeToolbarOrder((prev) => deactivateModeToolbar(prev, "tabs"))
    }
    const message = e instanceof Error ? e.message : String(e)
    return segmentFailure("runtime", [tError("error.generic", ctx.locale, { message })], message)
  }
}

function applyTranslateOn(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  ctx.deps.lineRef.current = ""
  if (!isBuiltInTranslatorSupported()) {
    void (async () => {
      await ctx.deps.appendLogLines([
        `> ${ctx.trimmed}`,
        tTranslate("translate.hostUnsupported", ctx.locale)
      ])
      ctx.deps.focusPrompt()
    })()
    return true
  }
  void (async () => {
    await saveTranslateEnabled(true)
    ctx.deps.setTranslateEnabled(true)
    ctx.deps.setModeToolbarOrder((prev) => activateModeToolbar(prev, "translate"))
    await ctx.deps.appendLogLines([
      `> ${ctx.trimmed}`,
      translateOnLogLine(
        ctx.deps.uiSettings.locale,
        settingTokenForPairId(ctx.deps.translatePairIdRef.current)
      )
    ])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyTranslateOnSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  if (!isBuiltInTranslatorSupported()) {
    return segmentFailure("runtime", [tTranslate("translate.hostUnsupported", ctx.locale)])
  }
  await saveTranslateEnabled(true)
  ctx.deps.setTranslateEnabled(true)
  ctx.deps.setModeToolbarOrder((prev) => activateModeToolbar(prev, "translate"))
  return segmentSuccess([
    translateOnLogLine(
      ctx.deps.uiSettings.locale,
      settingTokenForPairId(ctx.deps.translatePairIdRef.current)
    )
  ])
}

function applyTranslateOff(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  ctx.deps.lineRef.current = ""
  void (async () => {
    await saveTranslateEnabled(false)
    ctx.deps.setTranslateEnabled(false)
    ctx.deps.setModeToolbarOrder((prev) => deactivateModeToolbar(prev, "translate"))
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`, tTranslate("translate.off", ctx.locale)])
    ctx.deps.activatePaneFocus("terminal")
  })()
  return true
}

async function applyTranslateOffSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  await saveTranslateEnabled(false)
  ctx.deps.setTranslateEnabled(false)
  ctx.deps.setModeToolbarOrder((prev) => deactivateModeToolbar(prev, "translate"))
  ctx.deps.activatePaneFocus("terminal")
  return segmentSuccess([tTranslate("translate.off", ctx.locale)])
}

function applyTranslateSetting(ctx: CommandDispatchContext, pairRaw: string): boolean {
  const pair: TranslationPairId | null =
    pairRaw === "ja-en" || pairRaw === "en-ja"
      ? pairRaw
      : pairIdFromSettingToken(pairRaw)
  if (pair === null) {
    return false
  }
  finishCommand(ctx)
  ctx.deps.lineRef.current = ""
  void (async () => {
    await saveTranslatePair(pair)
    ctx.deps.setTranslatePairId(pair)
    ctx.deps.resetNavTranslateSession()
    const token = settingTokenForPairId(pair)
    await ctx.deps.appendLogLines([
      `> ${ctx.trimmed}`,
      tTranslate("translate.pairSet", ctx.locale, { token })
    ])
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyTranslateSettingSegment(
  ctx: CommandDispatchContext,
  pairRaw: string
): Promise<SegmentOutcome> {
  const pair: TranslationPairId | null =
    pairRaw === "ja-en" || pairRaw === "en-ja"
      ? pairRaw
      : pairIdFromSettingToken(pairRaw)
  if (pair === null) {
    return segmentFailure("usage", [tError("error.generic", ctx.locale, { message: ctx.trimmed })])
  }
  await saveTranslatePair(pair)
  ctx.deps.setTranslatePairId(pair)
  ctx.deps.resetNavTranslateSession()
  const token = settingTokenForPairId(pair)
  return segmentSuccess([tTranslate("translate.pairSet", ctx.locale, { token })])
}

function resolveSnapshotParsed(ctx: CommandDispatchContext, lineFromAction: string) {
  return parseSnapshotSaveLine(ctx.trimmed) ?? parseSnapshotSaveLine(`snapshot -save ${lineFromAction}`)
}

function applySnapshotSave(ctx: CommandDispatchContext, lineFromAction: string): boolean {
  const parsed = resolveSnapshotParsed(ctx, lineFromAction)
  if (parsed === null) {
    return false
  }
  finishCommand(ctx)
  ctx.deps.setSubCmdPicker(null)
  void ctx.deps.runSnapshotSave(ctx.trimmed, parsed.tabId)
  ctx.deps.focusPrompt()
  return true
}

async function applySnapshotSaveSegment(
  ctx: CommandDispatchContext,
  lineFromAction: string
): Promise<SegmentOutcome> {
  const parsed = resolveSnapshotParsed(ctx, lineFromAction)
  if (parsed === null) {
    return segmentFailure("usage", [tError("error.generic", ctx.locale, { message: "snapshot -save" })])
  }
  ctx.deps.setSubCmdPicker(null)
  const result = await saveSnapshotFromTab(parsed.tabId, { sessionId: ctx.deps.sessionId })
  const lines = snapshotSaveLogLinesForResult(ctx.locale, result)
  if (result.ok) {
    return segmentSuccess(lines)
  }
  return segmentFailure("runtime", lines, lines[0])
}

function resolveOpenPlainListPlan(
  action: Extract<UiActionIR, { kind: "open_plain_list" }>
): { listId: ListCommandId; match: unknown; listPlan: NonNullable<ReturnType<typeof listPlanFromOpenPlainList>> } | null {
  const fromIr = listPlanFromOpenPlainList(action)
  if (fromIr !== null) {
    return { listId: fromIr.listId, match: fromIr.match, listPlan: fromIr }
  }
  // EN: Legacy fallback for list_ids not yet stamped (dom via open_plain_list unused today).
  const listId = parseListCommandId(action.list_id)
  if (listId === null) {
    return null
  }
  const matchResult = buildPlainListMatch(listId, action.line)
  if (matchResult.ok === false) {
    return null
  }
  return {
    listId,
    match: matchResult.match,
    listPlan: { listId, match: matchResult.match, showUrl: false }
  }
}

function applyOpenPlainList(
  ctx: CommandDispatchContext,
  action: Extract<UiActionIR, { kind: "open_plain_list" }>
): boolean {
  if (isBareDeviceScope(action.device_scope, action.device_id)) {
    finishCommand(ctx)
    void ctx.deps.appendLogLines([tCmd("cmd.cli.device.needIdOrBrowse", ctx.locale)])
    ctx.deps.focusPrompt()
    return true
  }
  const resolved = resolveOpenPlainListPlan(action)
  if (resolved === null) {
    return false
  }
  finishCommand(ctx)
  void (async () => {
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`])
    const busyToken = ctx.deps.beginCommandBusy(tShell("shell.commandBusy.working", ctx.locale))
    try {
      const lines = await runPlainListForCommandId(
        resolved.listId,
        resolved.match,
        listFetchContext(ctx)
      )
      if (ctx.deps.isBusyTokenActive(busyToken)) {
        await ctx.deps.appendLogLines(lines)
      }
    } catch (e) {
      if (ctx.deps.isBusyTokenActive(busyToken)) {
        await ctx.deps.appendLogLines([
          tError("error.generic", ctx.locale, {
            message: e instanceof Error ? e.message : String(e)
          })
        ])
      }
    } finally {
      ctx.deps.endCommandBusy(busyToken)
    }
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyOpenPlainListSegment(
  ctx: CommandDispatchContext,
  action: Extract<UiActionIR, { kind: "open_plain_list" }>
): Promise<SegmentOutcome> {
  if (isBareDeviceScope(action.device_scope, action.device_id)) {
    return segmentFailure("usage", [tCmd("cmd.cli.device.needIdOrBrowse", ctx.locale)])
  }
  const resolved = resolveOpenPlainListPlan(action)
  if (resolved === null) {
    return segmentFailure("unknown", [`error: unknown list: ${action.list_id}`])
  }
  try {
    const lines = await runPlainListForCommandId(
      resolved.listId,
      resolved.match,
      listFetchContext(ctx)
    )
    return segmentSuccess(lines, undefined, undefined, resolved.listPlan)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return segmentFailure("runtime", [tError("error.generic", ctx.locale, { message })], message)
  }
}

function resolveOpenPickerPlan(
  action: Extract<UiActionIR, { kind: "open_picker" }>
): { listId: ListCommandId; match: unknown; showUrl: boolean } | null {
  const fromIr = listPlanFromOpenPlainList({
    list_id: action.list_id,
    line: action.line,
    show_url: action.show_url,
    device_scope: action.device_scope,
    device_id: action.device_id
  })
  if (fromIr !== null) {
    return {
      listId: fromIr.listId,
      match: fromIr.match,
      showUrl: action.show_url === "true" || fromIr.showUrl
    }
  }
  const listId = parseListCommandId(action.list_id)
  if (listId === null) {
    return null
  }
  const matchResult = buildPickerListMatch(listId, action.line, action.show_url)
  if (matchResult.ok === false) {
    return null
  }
  return {
    listId,
    match: matchResult.match,
    showUrl: listId === "tabs" ? action.show_url === "true" : false
  }
}

function applyOpenPicker(
  ctx: CommandDispatchContext,
  action: Extract<UiActionIR, { kind: "open_picker" }>
): boolean {
  if (isBareDeviceScope(action.device_scope, action.device_id)) {
    finishCommand(ctx)
    void ctx.deps.appendLogLines([tCmd("cmd.cli.device.needIdOrBrowse", ctx.locale)])
    ctx.deps.focusPrompt()
    return true
  }
  const resolved = resolveOpenPickerPlan(action)
  if (resolved === null) {
    return false
  }
  recordOnly(ctx)
  ctx.deps.setSubCmdPicker(null)
  void (async () => {
    await ctx.deps.appendLogLines([`> ${ctx.trimmed}`], "stdout")
    const busyToken = ctx.deps.beginCommandBusy(tShell("shell.commandBusy.working", ctx.locale))
    try {
      const listResult = await fetchListResultById(
        resolved.listId,
        resolved.match,
        listFetchContext(ctx)
      )
      if (!ctx.deps.isBusyTokenActive(busyToken)) {
        return
      }
      const outcome = await openPickerFromListResult(
        listResult,
        { showUrl: resolved.showUrl },
        ctx.deps,
        ctx.locale
      )
      clearPrompt(ctx.deps)
      if (outcome.stdout.length > 0) {
        await ctx.deps.appendLogLines(outcome.stdout, "stdout")
      }
      if (outcome.stderr.length > 0) {
        await ctx.deps.appendLogLines(outcome.stderr, "stderr")
      }
      if (outcome.exitStatus !== 0) {
        ctx.deps.focusPrompt()
      }
    } catch (e) {
      if (!ctx.deps.isBusyTokenActive(busyToken)) {
        return
      }
      await ctx.deps.appendLogLines([
        tError("error.generic", ctx.locale, {
          message: e instanceof Error ? e.message : String(e)
        })
      ])
      ctx.deps.focusPrompt()
    } finally {
      ctx.deps.endCommandBusy(busyToken)
    }
  })()
  return true
}

async function applyOpenPickerSegment(
  ctx: CommandDispatchContext,
  action: Extract<UiActionIR, { kind: "open_picker" }>
): Promise<SegmentOutcome> {
  if (isBareDeviceScope(action.device_scope, action.device_id)) {
    return segmentFailure("usage", [tCmd("cmd.cli.device.needIdOrBrowse", ctx.locale)])
  }
  const resolved = resolveOpenPickerPlan(action)
  if (resolved === null) {
    return segmentFailure("unknown", [`error: unknown list: ${action.list_id}`])
  }
  try {
    const listResult = await fetchListResultById(
      resolved.listId,
      resolved.match,
      listFetchContext(ctx)
    )
    return openPickerFromListResult(
      listResult,
      { showUrl: resolved.showUrl },
      ctx.deps,
      ctx.locale
    )
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return segmentFailure("runtime", [tError("error.generic", ctx.locale, { message })], message)
  }
}

function applyClosePicker(ctx: CommandDispatchContext, slot: string): boolean {
  finishCommand(ctx)
  void (async () => {
    const logLines = [`> ${ctx.trimmed}`]
    logLines.push(...closePickerLines(ctx, slot))
    await ctx.deps.appendLogLines(logLines)
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyClosePickerSegment(
  ctx: CommandDispatchContext,
  slot: string
): Promise<SegmentOutcome> {
  return segmentSuccess(closePickerLines(ctx, slot))
}

function closePickerLines(ctx: CommandDispatchContext, slot: string): string[] {
  switch (slot) {
    case "setting":
      if (ctx.deps.settingListPickerRef.current !== null) {
        ctx.deps.closeSettingPickerColumn()
        return [tSetting("setting.picker.closed", ctx.locale)]
      }
      return [tSetting("setting.picker.notOpen", ctx.locale)]
    case "bookmark":
      if (ctx.deps.bookmarkPickerRef.current !== null) {
        ctx.deps.closeBookmarkPickerColumn()
        return [tBookmark("bookmark.picker.closed", ctx.locale)]
      }
      return [tBookmark("bookmark.picker.notOpen", ctx.locale)]
    case "history":
      if (ctx.deps.historyPickerRef.current !== null) {
        ctx.deps.closeHistoryPickerColumn()
        return [tHistory("history.picker.closed", ctx.locale)]
      }
      return [tHistory("history.picker.notOpen", ctx.locale)]
    case "tabs":
      if (ctx.deps.tabPickerRef.current !== null) {
        closeTabPickerEngineForSession(ctx.deps.sessionId)
        ctx.deps.setTabPicker(ctx.deps.sessionId, null)
        ctx.deps.setModeToolbarOrder((prev) => deactivateModeToolbar(prev, "tabs"))
        ctx.deps.activatePaneFocus("terminal")
        return [tTabs("tabs.picker.closed", ctx.locale)]
      }
      return [tTabs("tabs.picker.notOpen", ctx.locale)]
    case "search": {
      const hadActiveJob = ctx.deps.jobRunner.isActive("search-list")
      if (hadActiveJob) {
        ctx.deps.jobRunner.cancel("search-list")
      }
      ctx.deps.clearSearchLoadingProgress()
      if (ctx.deps.searchListPickerRef.current !== null) {
        ctx.deps.setSearchListPicker(ctx.deps.sessionId, null)
        ctx.deps.setModeToolbarOrder((prev) => deactivateModeToolbar(prev, "search"))
        ctx.deps.activatePaneFocus("terminal")
        return [tSearch("search.picker.closed", ctx.locale)]
      }
      if (hadActiveJob) {
        return [tSearch("search.picker.cancelled", ctx.locale)]
      }
      return [tSearch("search.picker.notOpen", ctx.locale)]
    }
    case "dom": {
      const hadActiveDomJob = ctx.deps.jobRunner.isActive("dom-list")
      if (hadActiveDomJob) {
        ctx.deps.jobRunner.cancel("dom-list")
      }
      if (ctx.deps.domListPickerRef.current !== null) {
        ctx.deps.setDomListPicker(ctx.deps.sessionId, null)
        ctx.deps.setModeToolbarOrder((prev) => deactivateModeToolbar(prev, "dom"))
        ctx.deps.activatePaneFocus("terminal")
        return [tDom("dom.picker.closed", ctx.locale)]
      }
      return [tDom("dom.picker.notOpen", ctx.locale)]
    }
    default:
      return [tError("error.generic", ctx.locale, { message: `unknown picker slot: ${slot}` })]
  }
}

function applyContinuationPrompt(ctx: CommandDispatchContext, prefix: string): boolean {
  recordOnly(ctx)
  setContinuationPrompt(ctx.deps, prefix)
  ctx.deps.setSubCmdPicker(null)
  return true
}

// ---- bookmark-send ----

function parseBookmarkSendPayload(payload: string): {
  urls: string[]
  groupTitle: string | null
  parentId: string | null
} {
  const parts = splitShellWords(payload.trim()).filter((p) => p.length > 0)
  let groupTitle: string | null = null
  let parentId: string | null = null
  const urls: string[] = []
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!
    if (part === "--group" && i + 1 < parts.length) {
      groupTitle = parts[i + 1]!
      i += 1
      continue
    }
    if (part === "--parent" && i + 1 < parts.length) {
      parentId = parts[i + 1]!
      i += 1
      continue
    }
    urls.push(part)
  }
  return { urls, groupTitle, parentId }
}

function applySyncBookmarkSend(
  ctx: CommandDispatchContext,
  deviceId: string,
  mode: string,
  payload: string
): boolean {
  finishCommand(ctx)
  void applySyncUiLog(syncSink(ctx), ctx.trimmed, () =>
    runSyncBookmarkSend(deviceId, mode, payload)
  )
  return true
}

async function applySyncBookmarkSendSegment(
  ctx: CommandDispatchContext,
  deviceId: string,
  mode: string,
  payload: string
): Promise<SegmentOutcome> {
  return syncUiSegmentOutcome(ctx.locale, () =>
    runSyncBookmarkSend(deviceId, mode, payload)
  )
}

async function runSyncBookmarkSend(
  deviceId: string,
  mode: string,
  payload: string
): Promise<{ ok: boolean; lines: string[] }> {
  const { urls, groupTitle, parentId } = parseBookmarkSendPayload(payload)
  if (urls.length === 0) {
    return { ok: false, lines: ["sync.bookmarkSend.noUrls"] }
  }
  const items = urls.map((url) => ({ url, title: url }))

  const shouldOpen = mode === "open" || mode === "both"
  const shouldSave = mode === "save" || mode === "both"

  const lines: string[] = []
  let ok = true

  if (shouldOpen) {
    const result = await getSyncService().openRemote(deviceId, urls, groupTitle)
    lines.push(...result.lines)
    if (!result.ok) {
      ok = false
    }
  }
  if (shouldSave) {
    const importResult = await importRemoteBookmarks(deviceId, parentId, items)
    lines.push(...importResult.lines)
    if (!importResult.ok) {
      ok = false
    }
  }
  return { ok, lines }
}

// ---- bookmark-backup / bookmark-restore ----

function applyBookmarkBackup(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const logLines = [`> ${ctx.trimmed}`]
    try {
      const result = await exportBookmarkBackup()
      logLines.push(`bookmark.backup.ok:file=${result.filename};count=${result.nodeCount}`)
    } catch (e) {
      logLines.push(`bookmark.backup.error:${e instanceof Error ? e.message : String(e)}`)
    }
    await ctx.deps.appendLogLines(logLines)
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyBookmarkBackupSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  try {
    const result = await exportBookmarkBackup()
    return segmentSuccess([`bookmark.backup.ok:file=${result.filename};count=${result.nodeCount}`])
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return segmentFailure("runtime", [`bookmark.backup.error:${message}`])
  }
}

function applyBookmarkRestore(ctx: CommandDispatchContext, _asBookmarks: string): boolean {
  finishCommand(ctx)
  void (async () => {
    const logLines = [`> ${ctx.trimmed}`]
    const result = await restoreBookmarksFromFile()
    if (!result.ok) {
      if ("cancelled" in result && result.cancelled) {
        logLines.push("bookmark.restore.cancelled")
      } else if ("error" in result) {
        logLines.push(`bookmark.restore.error:${result.error}`)
      }
    } else {
      logLines.push(`bookmark.restore.ok:created=${result.created}`)
    }
    await ctx.deps.appendLogLines(logLines)
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyBookmarkRestoreSegment(
  ctx: CommandDispatchContext,
  _asBookmarks: string
): Promise<SegmentOutcome> {
  const result = await restoreBookmarksFromFile()
  if (!result.ok) {
    if ("cancelled" in result && result.cancelled) {
      return segmentFailure("interactive", ["bookmark.restore.cancelled"])
    }
    return segmentFailure("runtime", ["error" in result ? `bookmark.restore.error:${result.error}` : "bookmark.restore.failed"])
  }
  return segmentSuccess([`bookmark.restore.ok:created=${result.created}`])
}

// ---- history-backup / history-restore ----

function applyHistoryBackup(ctx: CommandDispatchContext): boolean {
  finishCommand(ctx)
  void (async () => {
    const logLines = [`> ${ctx.trimmed}`]
    try {
      const result = await exportHistoryBackup()
      logLines.push(`history.backup.ok:file=${result.filename};count=${result.itemCount}`)
    } catch (e) {
      logLines.push(`history.backup.error:${e instanceof Error ? e.message : String(e)}`)
    }
    await ctx.deps.appendLogLines(logLines)
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyHistoryBackupSegment(ctx: CommandDispatchContext): Promise<SegmentOutcome> {
  try {
    const result = await exportHistoryBackup()
    return segmentSuccess([`history.backup.ok:file=${result.filename};count=${result.itemCount}`])
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return segmentFailure("runtime", [`history.backup.error:${message}`])
  }
}

function historyRestoreMode(asBookmarks: string): "url" | "as-bookmarks" {
  return asBookmarks.trim() === "1" ? "as-bookmarks" : "url"
}

function applyHistoryRestore(ctx: CommandDispatchContext, asBookmarks: string): boolean {
  finishCommand(ctx)
  void (async () => {
    const logLines = [`> ${ctx.trimmed}`]
    const result = await restoreHistoryFromFile(historyRestoreMode(asBookmarks))
    if (!result.ok) {
      if ("cancelled" in result && result.cancelled) {
        logLines.push("history.restore.cancelled")
      } else if ("error" in result) {
        logLines.push(`history.restore.error:${result.error}`)
      }
    } else {
      logLines.push(`history.restore.ok:restored=${result.restored}`)
    }
    await ctx.deps.appendLogLines(logLines)
    ctx.deps.focusPrompt()
  })()
  return true
}

async function applyHistoryRestoreSegment(
  ctx: CommandDispatchContext,
  asBookmarks: string
): Promise<SegmentOutcome> {
  const result = await restoreHistoryFromFile(historyRestoreMode(asBookmarks))
  if (!result.ok) {
    if ("cancelled" in result && result.cancelled) {
      return segmentFailure("interactive", ["history.restore.cancelled"])
    }
    return segmentFailure("runtime", ["error" in result ? `history.restore.error:${result.error}` : "history.restore.failed"])
  }
  return segmentSuccess([`history.restore.ok:restored=${result.restored}`])
}
