import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  bookmarkSendPlan,
  openSendPlan
} from "../../../../shared/lib/features/sync/decide/send-payload-plan.ts"

before(() => {
  ensureBmxtCoreForTests()
})

describe("bookmarkSendPlan (Rust send_payload)", () => {
  it("returns open / save steps with sanitized fields", async () => {
    const plan = await bookmarkSendPlan(
      "both",
      "--parent folder_1 --group 'Work 1' https://a.example/ javascript:alert(1)"
    )
    assert.deepEqual(plan, {
      kind: "send",
      open: true,
      save: true,
      urls: ["https://a.example/"],
      groupTitle: "Work 1",
      parentId: "folder_1"
    })
  })

  it("refuses a payload without http(s) URLs", async () => {
    assert.deepEqual(await bookmarkSendPlan("save", "file:///etc/passwd"), {
      kind: "refuse",
      line: "sync.open.noUrls"
    })
  })

  it("drops an invalid parent id and caps URLs at 20", async () => {
    const urls = Array.from({ length: 25 }, (_, i) => `https://e${String(i)}.example/`)
    const plan = await bookmarkSendPlan("open", `--parent '../x' ${urls.join(" ")}`)
    assert.equal(plan.kind, "send")
    if (plan.kind === "send") {
      assert.equal(plan.parentId, null)
      assert.equal(plan.urls.length, 20)
      assert.equal(plan.save, false)
    }
  })

  it("throws on an unknown mode (fail closed)", async () => {
    await assert.rejects(bookmarkSendPlan("delete", "https://a.example/"))
  })
})

describe("openSendPlan (Rust send_payload)", () => {
  it("refuses when no URL is usable", async () => {
    assert.deepEqual(await openSendPlan("--close"), { kind: "refuse", line: "sync.open.noUrls" })
  })
})
