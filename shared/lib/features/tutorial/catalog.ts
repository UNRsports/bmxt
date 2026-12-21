import { TAB_LIST_PICKER_TUTORIAL } from "./tutorials/tab-list-picker.ts"
import type { TutorialDefinition } from "./types.ts"

/** EN: Default lesson for first-run auto-start and bare `tutorial`. */
export const DEFAULT_TUTORIAL_ID = TAB_LIST_PICKER_TUTORIAL.id

const TUTORIALS: readonly TutorialDefinition[] = [TAB_LIST_PICKER_TUTORIAL]

/**
 * EN: Stored progress ids from before a tutorial was renamed → current id.
 * JA: 改名前に保存された進捗の id → 現在の id。
 */
export const LEGACY_TUTORIAL_IDS: ReadonlyMap<string, string> = new Map([
  ["tab-list-browse", TAB_LIST_PICKER_TUTORIAL.id]
])

const BY_ID = new Map<string, TutorialDefinition>(
  TUTORIALS.map((tutorial) => [tutorial.id, tutorial])
)

export function listTutorials(): readonly TutorialDefinition[] {
  return TUTORIALS
}

export function getTutorialById(id: string): TutorialDefinition | null {
  return BY_ID.get(id) ?? null
}

export function getDefaultTutorial(): TutorialDefinition {
  const tutorial = BY_ID.get(DEFAULT_TUTORIAL_ID)
  if (tutorial === undefined) {
    throw new Error(`default tutorial missing: ${DEFAULT_TUTORIAL_ID}`)
  }
  return tutorial
}
