export type FetchQueueCycle = (signal: AbortSignal) => Promise<void>

export const BOOLEAN_QUEUED_FLAGS = [
  'grokOnlyFetchQueued',
  'cursorOnlyFetchQueued',
  'copilotOnlyFetchQueued',
  'openCodeGoOnlyFetchQueued',
  'zcodeOnlyFetchQueued',
  'deepseekOnlyFetchQueued',
  'codebuddyOnlyFetchQueued'
] as const

export type BooleanQueuedFlag = (typeof BOOLEAN_QUEUED_FLAGS)[number]

export const REGULAR_POLL_RESET_PROVIDERS = [
  'claude',
  'codex',
  'kimi',
  'grok',
  'antigravity'
] as const

/** Antigravity 专用串行队列执行器。 */
export async function executeAntigravityFetchQueue<T>(host: {
  first: T
  waitInactive: () => Promise<void>
  setRunning: (v: boolean) => void
  setFetching: (v: boolean) => void
  clearAborted: () => void
  isStopped: () => boolean
  getSignal: () => AbortSignal
  runCycle: (signal: AbortSignal, current: T) => Promise<void>
  takeNext: () => T | null
  resolveIdleWaiters: () => void
  onSettled: () => void
}): Promise<void> {
  host.setFetching(true)
  try {
    await host.waitInactive()
    host.setRunning(true)
    let next: T | null = host.first
    while (next && !host.isStopped()) {
      host.clearAborted()
      const current = next
      await host.runCycle(host.getSignal(), current)
      if (host.isStopped()) {
        break
      }
      next = host.takeNext()
    }
  } finally {
    host.setRunning(false)
    host.setFetching(false)
    host.clearAborted()
    host.takeNext()
    host.resolveIdleWaiters()
    host.onSettled()
  }
}

/** 共享 Provider 串行队列执行器。 */
export async function executeSharedFetchQueue(host: {
  first: FetchQueueCycle
  setFetching: (v: boolean) => void
  runWithAbortSignal: (cycle: FetchQueueCycle) => Promise<AbortSignal>
  takeNextCycle: () => FetchQueueCycle | null
  clearThrewAt: () => void
  markThrewNow: () => void
  rejectWaiters: (error: unknown) => void
  clearSharedQueued: () => void
  resolveWaiters: () => void
  onSettled: () => void
}): Promise<void> {
  host.setFetching(true)
  try {
    let cycle: FetchQueueCycle | null = host.first
    while (cycle) {
      const signal = await host.runWithAbortSignal(cycle)
      if (signal.aborted) {
        break
      }
      cycle = host.takeNextCycle()
    }
    host.clearThrewAt()
  } catch (error) {
    host.markThrewNow()
    host.rejectWaiters(error)
    throw error
  } finally {
    host.setFetching(false)
    host.clearSharedQueued()
    host.resolveWaiters()
    host.onSettled()
  }
}
