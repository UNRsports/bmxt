/**
 * EN: Local nav target driver — this browser's tabs via nav-tab-bridge.
 * JA: ローカル nav 対象ドライバ — このブラウザのタブを nav-tab-bridge で操作。
 */

import {
  applyNavTypingOnTab,
  clearNavTypingOnTab,
  clickNavOverlayOnTab,
  jumpQueryNavOverlayOnTab,
  moveNavOverlayOnTab,
  navMenuInputOnTab,
  peekNavSelectionOnTab,
  resolveTabDisplayTitle,
  resyncNavSpatialOnTab,
  revertNavTypingOnTab,
  startNavOverlayOnTab,
  stopNavOverlayOnTab,
  textSelCancelOnTab,
  textSelMarkOnTab,
  toggleNavMenuOnTab
} from "./nav-tab-bridge"
import type { NavTabDriver } from "./nav-tab-driver"

export const localNavTabDriver: NavTabDriver = {
  kind: "local",
  start: startNavOverlayOnTab,
  stop: stopNavOverlayOnTab,
  move: moveNavOverlayOnTab,
  resyncSpatial: resyncNavSpatialOnTab,
  click: clickNavOverlayOnTab,
  peekSelection: peekNavSelectionOnTab,
  jumpQuery: jumpQueryNavOverlayOnTab,
  clearTyping: clearNavTypingOnTab,
  applyTyping: applyNavTypingOnTab,
  revertTyping: revertNavTypingOnTab,
  toggleMenu: toggleNavMenuOnTab,
  menuInput: navMenuInputOnTab,
  textSelMark: textSelMarkOnTab,
  textSelCancel: textSelCancelOnTab,
  tabTitle: resolveTabDisplayTitle,
  dispose: () => {}
}
