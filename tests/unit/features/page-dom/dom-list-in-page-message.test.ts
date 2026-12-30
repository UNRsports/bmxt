import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  DOM_CLEAR_HIGHLIGHT_CHANNEL,
  DOM_CLICK_LINK_PATH_CHANNEL,
  DOM_SCROLL_TO_PATH_CHANNEL,
  DOM_SEMANTIC_ENTRIES_CHANNEL,
  isDomClearHighlightRequest,
  isDomClickLinkPathRequest,
  isDomScrollToPathRequest,
  isDomSemanticEntriesRequest,
  isPageScrollRequest,
  PAGE_SCROLL_CHANNEL
} from "../../../../shared/lib/features/page-dom/dom-list-in-page-message.ts"

describe("dom-list-in-page-message", () => {
  it("accepts semantic entries requests", () => {
    assert.equal(
      isDomSemanticEntriesRequest({
        channel: DOM_SEMANTIC_ENTRIES_CHANNEL,
        mode: "html",
        kind: "link"
      }),
      true
    )
    assert.equal(
      isDomSemanticEntriesRequest({
        channel: DOM_SEMANTIC_ENTRIES_CHANNEL,
        mode: "react",
        kind: "heading"
      }),
      true
    )
    assert.equal(
      isDomSemanticEntriesRequest({
        channel: DOM_SEMANTIC_ENTRIES_CHANNEL,
        mode: "html",
        kind: "link",
        scope: "viewport",
        showTag: true,
        emptyImageAltLabel: "altなし"
      }),
      true
    )
    assert.equal(
      isDomSemanticEntriesRequest({
        channel: DOM_SEMANTIC_ENTRIES_CHANNEL,
        mode: "html",
        kind: "link",
        showTag: "yes"
      }),
      false
    )
    assert.equal(
      isDomSemanticEntriesRequest({
        channel: DOM_SEMANTIC_ENTRIES_CHANNEL,
        mode: "html",
        kind: "link",
        scope: "invalid"
      }),
      false
    )
    assert.equal(
      isDomSemanticEntriesRequest({
        channel: DOM_SEMANTIC_ENTRIES_CHANNEL,
        mode: "html",
        kind: "unknown"
      }),
      false
    )
  })

  it("accepts scroll-to-path requests with integer paths", () => {
    assert.equal(
      isDomScrollToPathRequest({
        channel: DOM_SCROLL_TO_PATH_CHANNEL,
        path: [0, 2, -1, 1],
        persist: true,
        instant: true
      }),
      true
    )
    assert.equal(
      isDomScrollToPathRequest({
        channel: DOM_SCROLL_TO_PATH_CHANNEL,
        path: [0, 1.5]
      }),
      false
    )
  })

  it("accepts clear-highlight requests", () => {
    assert.equal(
      isDomClearHighlightRequest({ channel: DOM_CLEAR_HIGHLIGHT_CHANNEL }),
      true
    )
    assert.equal(isDomClearHighlightRequest({ channel: "other" }), false)
  })

  it("accepts click-link-path requests with integer paths", () => {
    assert.equal(
      isDomClickLinkPathRequest({
        channel: DOM_CLICK_LINK_PATH_CHANNEL,
        path: [0, 1, 2]
      }),
      true
    )
    assert.equal(
      isDomClickLinkPathRequest({
        channel: DOM_CLICK_LINK_PATH_CHANNEL,
        path: [0, 1.5]
      }),
      false
    )
  })

  it("accepts page-scroll requests within selector and step bounds", () => {
    assert.equal(
      isPageScrollRequest({
        channel: PAGE_SCROLL_CHANNEL,
        direction: "down",
        selector: "main",
        stepVh: 100
      }),
      true
    )
    assert.equal(
      isPageScrollRequest({
        channel: PAGE_SCROLL_CHANNEL,
        direction: "up",
        selector: "",
        stepVh: 1
      }),
      true
    )
    assert.equal(
      isPageScrollRequest({
        channel: PAGE_SCROLL_CHANNEL,
        direction: "side",
        selector: "",
        stepVh: 100
      }),
      false
    )
    assert.equal(
      isPageScrollRequest({
        channel: PAGE_SCROLL_CHANNEL,
        direction: "down",
        selector: "x".repeat(513),
        stepVh: 100
      }),
      false
    )
    assert.equal(
      isPageScrollRequest({
        channel: PAGE_SCROLL_CHANNEL,
        direction: "down",
        selector: "",
        stepVh: 0
      }),
      false
    )
  })
})
