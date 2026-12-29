/**
 * EN: Callers that arrive while an attempt is running share its result. Two door handshakes in
 *     parallel would each close the other's session with the CLI.
 * JA: 実行中に来た呼び出しは同じ結果を共有する。door の握手が並行すると、互いの CLI セッションを
 *     閉じてしまう。
 */
export type SingleFlight<T> = {
  /** EN: Join the running attempt, or start one. */
  run: () => Promise<T>
  /** EN: Let a running attempt finish, then run one that started after this call. */
  runFresh: () => Promise<T>
}

export function createSingleFlight<T>(attemptOnce: () => Promise<T>): SingleFlight<T> {
  let inFlight: Promise<T> | null = null

  function run(): Promise<T> {
    if (inFlight !== null) {
      return inFlight
    }
    const attempt = Promise.resolve()
      .then(attemptOnce)
      .finally(() => {
        inFlight = null
      })
    inFlight = attempt
    return attempt
  }

  async function runFresh(): Promise<T> {
    if (inFlight !== null) {
      try {
        await inFlight
      } catch {
        /* EN: The earlier attempt's failure belongs to its own callers. */
      }
    }
    return await run()
  }

  return { run, runFresh }
}
