import type { TutorialDefinition } from "../types.ts"

/**
 * EN: Teach `tab -list | picker` — type each token, notice candidates, open the tab picker.
 * JA: `tab -list | picker` を段階的に体験（候補表示 → ピッカー列）。
 */
export const TAB_LIST_PICKER_TUTORIAL: TutorialDefinition = {
  id: "tab-list-picker",
  titleKey: "tutorial.tabListPicker.title",
  steps: [
    {
      id: "type-tab",
      instructionKey: "tutorial.tabListPicker.step.typeTab",
      hintKey: "tutorial.tabListPicker.hint.typeTab",
      assert: {
        kind: "any",
        of: [
          {
            kind: "all",
            of: [
              { kind: "promptMatches", pattern: "^tab$" },
              { kind: "tokenPickerVisible", tier: "second" },
              { kind: "tokenPickerHas", token: "-list" }
            ]
          },
          { kind: "promptTokenPrefix", tokens: ["tab", "-list"] }
        ]
      }
    },
    {
      id: "type-list",
      instructionKey: "tutorial.tabListPicker.step.typeList",
      hintKey: "tutorial.tabListPicker.hint.typeList",
      assert: {
        kind: "any",
        of: [
          { kind: "promptTokenPrefix", tokens: ["tab", "-list"] },
          { kind: "promptMatches", pattern: "^tab\\s+-list(\\s|$)" }
        ]
      }
    },
    {
      id: "type-pipe",
      instructionKey: "tutorial.tabListPicker.step.typePipe",
      hintKey: "tutorial.tabListPicker.hint.typePipe",
      assert: {
        kind: "any",
        of: [
          { kind: "promptTokenPrefix", tokens: ["tab", "-list", "|"] },
          { kind: "promptMatches", pattern: "^tab\\s+-list\\s+\\|" }
        ]
      }
    },
    {
      id: "type-picker",
      instructionKey: "tutorial.tabListPicker.step.typePicker",
      hintKey: "tutorial.tabListPicker.hint.typePicker",
      assert: {
        kind: "any",
        of: [
          { kind: "promptTokenPrefix", tokens: ["tab", "-list", "|", "picker"] },
          { kind: "promptMatches", pattern: "^tab\\s+-list\\s+\\|\\s*picker\\b" }
        ]
      }
    },
    {
      id: "open-picker",
      instructionKey: "tutorial.tabListPicker.step.openPicker",
      hintKey: "tutorial.tabListPicker.hint.openPicker",
      assert: { kind: "tabsPickerOpen" }
    }
  ]
}
