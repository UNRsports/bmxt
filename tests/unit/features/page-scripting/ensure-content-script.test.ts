import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  listManifestContentScriptInjections,
  listManifestContentScriptMatches,
  selectInjectionsForUrl,
  urlMatchesContentScriptPattern
} from "../../../../shared/lib/features/page-scripting/ensure-content-script.ts"

describe("ensure-content-script manifest helpers", () => {
  it("lists js injections from content_scripts", () => {
    const manifest = {
      content_scripts: [
        {
          matches: ["https://*/*"],
          js: ["content-scripts/bmxt-nav-overlay.js"],
          all_frames: false,
          run_at: "document_idle"
        }
      ]
    } as chrome.runtime.Manifest
    const injections = listManifestContentScriptInjections(manifest)
    assert.equal(injections.length, 1)
    assert.deepEqual(injections[0]?.files, ["content-scripts/bmxt-nav-overlay.js"])
    assert.equal(injections[0]?.allFrames, false)
    assert.equal(injections[0]?.injectImmediately, false)
  })

  it("defaults matches when content_scripts omit them", () => {
    const matches = listManifestContentScriptMatches({} as chrome.runtime.Manifest)
    assert.deepEqual(matches, ["https://*/*"])
  })

  it("collects unique match patterns", () => {
    const manifest = {
      content_scripts: [
        { matches: ["https://*/*"], js: ["a.js"] },
        { matches: ["https://*/*", "https://example.com/*"], js: ["b.js"] }
      ]
    } as chrome.runtime.Manifest
    const matches = listManifestContentScriptMatches(manifest)
    assert.deepEqual(matches, ["https://*/*", "https://example.com/*"])
  })
})

describe("content script match filtering", () => {
  it("matches scheme, host, port and path like the browser", () => {
    assert.equal(urlMatchesContentScriptPattern("https://a.example/x", "https://*/*"), true)
    assert.equal(urlMatchesContentScriptPattern("http://a.example/x", "https://*/*"), false)
    assert.equal(urlMatchesContentScriptPattern("https://b.a.example/", "https://*.a.example/*"), true)
    assert.equal(urlMatchesContentScriptPattern("https://evil-a.example/", "https://*.a.example/*"), false)
    const setup = "http://127.0.0.1:17653/setup*"
    assert.equal(urlMatchesContentScriptPattern("http://127.0.0.1:17653/setup", setup), true)
    assert.equal(urlMatchesContentScriptPattern("http://127.0.0.1:17654/setup", setup), false)
    assert.equal(urlMatchesContentScriptPattern("http://127.0.0.1:17653/v1/hello", setup), false)
    assert.equal(urlMatchesContentScriptPattern("not a url", setup), false)
  })

  it("selects only injections whose matches cover the tab URL", () => {
    const manifest = {
      content_scripts: [
        { matches: ["https://*/*"], js: ["nav.js"] },
        { matches: ["http://127.0.0.1:17653/setup*", "http://localhost:17653/setup*"], js: ["setup.js"] }
      ]
    } as chrome.runtime.Manifest
    const injections = listManifestContentScriptInjections(manifest)
    const files = (url: string | undefined) =>
      selectInjectionsForUrl(injections, url).map((i) => i.files[0])
    assert.deepEqual(files("https://example.com/"), ["nav.js"])
    assert.deepEqual(files("http://localhost:17653/setup"), ["setup.js"])
    assert.deepEqual(files("http://example.com/"), [])
    assert.deepEqual(files(undefined), [])
  })
})
