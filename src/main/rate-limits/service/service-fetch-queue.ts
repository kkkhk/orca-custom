import { RateLimitServiceExplicitProviderCycles } from './service-explicit-provider-cycles'
import * as readingFetch from './antigravity-reading-fetch'
import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import { MIN_REFETCH_MS } from './service-types'
import {
  BOOLEAN_QUEUED_FLAGS,
  executeAntigravityFetchQueue,
  executeSharedFetchQueue,
  REGULAR_POLL_RESET_PROVIDERS,
  type BooleanQueuedFlag,
  type FetchQueueCycle
} from './service-fetch-queue-picker'

type FetchCycle = FetchQueueCycle

export abstract class RateLimitServiceFetchQueue extends RateLimitServiceExplicitProviderCycles {
  private missingKimiFetchQueued = false

  protected clearQueuedKimiFetch(): void {
    this.missingKimiFetchQueued = false
  }

  protected override clearSharedQueuedFetches(): void {
    super.clearSharedQueuedFetches()
    this.missingKimiFetchQueued = false
  }

  protected canRunQueuedKimiFetch(): boolean {
    return this.isProviderUsageEnabled('kimi')
  }

  protected async fetchMissingKimiUsage(): Promise<void> {
    if (!this.isProviderUsageEnabled('kimi')) {
      return
    }
    if (this.isFetching) {
      this.missingKimiFetchQueued = true
      return
    }
    return this.runFetchQueue((signal) => this.runFetchKimiOnlyCycle(signal))
  }

  protected onFetchQueueSettled(): void {}

  protected async fetchAll(options?: { force?: boolean; startedAt?: number }): Promise<void> {
    // Antigravity runs on its own lane so slow `agy` CLI probes never serialize other providers.
    // A busy shared lane makes every focus event plan a full fetch; don't spawn agy for each one.
    if (
      options?.force ||
      !this.isFetching ||
      !this.isWithinRefetchLimit(this.antigravityFetchStartedAt)
    ) {
      void this.fetchAntigravityOnly({ force: options?.force ?? false }).catch(() => {})
    }
    if (this.isFetching) {
      if (options?.force) {
        this.fullFetchQueued = { force: true }
        return this.waitForFetchIdle()
      }
      return
    }
    const startedAt = options?.startedAt ?? Date.now()
    this.pollScheduler.markRegularPoll(startedAt)
    for (const provider of REGULAR_POLL_RESET_PROVIDERS) {
      if (
        this.state[provider]?.status === 'error' &&
        (options?.force || !this.shouldSkipAutomatedFetch(provider, this.state[provider])) &&
        this.lastActiveFailureRetryAtByProvider[provider] > 0
      ) {
        this.lastActiveFailureRetryAtByProvider[provider] = startedAt
      }
    }
    // Only user-forced refreshes bypass Retry-After.
    return this.runFetchQueue((signal) =>
      this.runFetchAllCycle(signal, { force: options?.force ?? false })
    )
  }

  private fetchGatedProvider(
    flag: 'codexOnlyFetchQueued' | 'claudeOnlyFetchQueued' | 'kimiOnlyFetchQueued',
    run: FetchCycle,
    options?: { force?: boolean; allowDisabled?: boolean }
  ): Promise<void> {
    if (this.isFetching) {
      if (options?.force) {
        if (this[flag] !== 'allow-disabled') {
          this[flag] = options.allowDisabled ? 'allow-disabled' : 'gated'
        }
        return this.waitForFetchIdle()
      }
      return Promise.resolve()
    }
    return this.runFetchQueue(run)
  }

  protected fetchCodexOnly(options?: { force?: boolean; allowDisabled?: boolean }): Promise<void> {
    return this.fetchGatedProvider(
      'codexOnlyFetchQueued',
      (s) => this.runFetchCodexOnlyCycle(s, { allowDisabled: options?.allowDisabled ?? false }),
      options
    )
  }

  protected fetchClaudeOnly(options?: { force?: boolean; allowDisabled?: boolean }): Promise<void> {
    return this.fetchGatedProvider(
      'claudeOnlyFetchQueued',
      (s) =>
        this.runFetchClaudeOnlyCycle(s, {
          force: options?.force ?? false,
          allowDisabled: options?.allowDisabled ?? false
        }),
      options
    )
  }

  private fetchQueuedProvider(
    flag: BooleanQueuedFlag,
    run: FetchCycle,
    force?: boolean
  ): Promise<void> {
    if (this.isFetching) {
      if (force) {
        this[flag] = true
        return this.waitForFetchIdle()
      }
      return Promise.resolve()
    }
    return this.runFetchQueue(run)
  }

  private runFlaggedCycle(
    flag: BooleanQueuedFlag,
    signal: AbortSignal,
    force: boolean
  ): Promise<void> {
    const runners: Record<BooleanQueuedFlag, FetchCycle> = {
      grokOnlyFetchQueued: (s) => this.runFetchGrokOnlyCycle(s, { force }),
      cursorOnlyFetchQueued: (s) => this.runFetchCursorOnlyCycle(s, { force }),
      copilotOnlyFetchQueued: (s) => this.runFetchCopilotOnlyCycle(s, { force }),
      openCodeGoOnlyFetchQueued: (s) => this.runFetchOpenCodeGoOnlyCycle(s, { force }),
      zcodeOnlyFetchQueued: (s) => this.runFetchZcodeOnlyCycle(s, { force }),
      deepseekOnlyFetchQueued: (s) => this.runFetchDeepSeekOnlyCycle(s, { force }),
      codebuddyOnlyFetchQueued: (s) => this.runFetchCodeBuddyOnlyCycle(s, { force })
    }
    return runners[flag](signal)
  }

  private fetchFlaggedOnly(flag: BooleanQueuedFlag, options?: { force?: boolean }): Promise<void> {
    return this.fetchQueuedProvider(
      flag,
      (s) => this.runFlaggedCycle(flag, s, options?.force ?? false),
      options?.force
    )
  }

  protected fetchGrokOnly(options?: { force?: boolean }): Promise<void> {
    return this.fetchFlaggedOnly('grokOnlyFetchQueued', options)
  }

  protected fetchKimiOnly(options?: { force?: boolean; allowDisabled?: boolean }): Promise<void> {
    return this.fetchGatedProvider(
      'kimiOnlyFetchQueued',
      (s) => this.runFetchKimiOnlyCycle(s, { allowDisabled: options?.allowDisabled ?? false }),
      options
    )
  }

  protected fetchCursorOnly(options?: { force?: boolean }): Promise<void> {
    return this.fetchFlaggedOnly('cursorOnlyFetchQueued', options)
  }

  protected fetchCopilotOnly(options?: { force?: boolean }): Promise<void> {
    return this.fetchFlaggedOnly('copilotOnlyFetchQueued', options)
  }

  protected fetchOpenCodeGoOnly(options?: { force?: boolean }): Promise<void> {
    return this.fetchFlaggedOnly('openCodeGoOnlyFetchQueued', options)
  }

  protected fetchZcodeOnly(options?: { force?: boolean }): Promise<void> {
    return this.fetchFlaggedOnly('zcodeOnlyFetchQueued', options)
  }

  protected fetchDeepSeekOnly(options?: { force?: boolean }): Promise<void> {
    return this.fetchFlaggedOnly('deepseekOnlyFetchQueued', options)
  }

  protected fetchCodeBuddyOnly(options?: { force?: boolean }): Promise<void> {
    return this.fetchFlaggedOnly('codebuddyOnlyFetchQueued', options)
  }

  protected async fetchAntigravityOnly(
    options?: readingFetch.AntigravityFetchOptions
  ): Promise<void> {
    const allowDisabled = options?.allowDisabled === true
    if (!allowDisabled && !this.isProviderUsageEnabled('antigravity')) {
      const disabledSnapshot = providerDisabledUsageSnapshot('antigravity')
      if (this.state.antigravity !== disabledSnapshot) {
        this.updateState({ ...this.state, antigravity: disabledSnapshot })
      }
      return
    }
    if (this.isAntigravityFetching) {
      if (options?.force) {
        this.antigravityFetchQueued = readingFetch.mergeAntigravityQueuedFetch(
          this.antigravityFetchQueued,
          { force: true, allowDisabled, origin: options.origin }
        )
        return this.waitForAntigravityFetchIdle()
      }
      if (this.antigravityInFlightAborted) {
        this.antigravityFetchQueued ??= { force: false, origin: options?.origin }
      }
      return
    }
    return this.runAntigravityFetchQueue({ ...options, force: options?.force ?? false })
  }

  protected isWithinRefetchLimit(since: number): boolean {
    const elapsed = Date.now() - since
    return elapsed >= 0 && elapsed < MIN_REFETCH_MS
  }

  private async runAntigravityFetchQueue(
    first: readingFetch.AntigravityQueuedFetch
  ): Promise<void> {
    await executeAntigravityFetchQueue({
      first,
      waitInactive: async () => {
        if (this.inactiveAntigravityQueue.inFlight) {
          await this.inactiveAntigravityQueue.inFlight.catch(() => {})
        }
      },
      setRunning: (v) => {
        this.isAntigravityCycleRunning = v
      },
      setFetching: (v) => {
        this.isAntigravityFetching = v
      },
      clearAborted: () => {
        this.antigravityInFlightAborted = false
      },
      isStopped: () => this.publicationStopped,
      getSignal: () => this.antigravityUsageAbortController.signal,
      runCycle: (signal, current) =>
        readingFetch.runWithAntigravityOriginProbeMode(
          current.origin,
          this.antigravityFetchTarget,
          () => this.runFetchAntigravityOnlyCycle(signal, current)
        ),
      takeNext: () => {
        const next = this.antigravityFetchQueued
        this.antigravityFetchQueued = null
        return next
      },
      resolveIdleWaiters: () => this.resolveAntigravityFetchIdleWaiters(),
      onSettled: () => this.onFetchQueueSettled()
    })
  }

  private async runFetchQueue(first: FetchCycle): Promise<void> {
    await executeSharedFetchQueue({
      first,
      setFetching: (v) => {
        this.isFetching = v
      },
      runWithAbortSignal: (cycle) => this.runWithFetchAbortSignal(cycle),
      takeNextCycle: () => this.takeQueuedFetchCycle(),
      clearThrewAt: () => {
        this.fetchThrewAt = 0
      },
      markThrewNow: () => {
        this.fetchThrewAt = Date.now()
      },
      rejectWaiters: (error) => {
        const waiters = this.fetchIdleWaiters
        this.fetchIdleWaiters = []
        for (const { reject } of waiters) {
          reject(error)
        }
      },
      clearSharedQueued: () => this.clearSharedQueuedFetches(),
      resolveWaiters: () => this.resolveFetchIdleWaiters(),
      onSettled: () => this.onFetchQueueSettled()
    })
  }

  private takeQueuedFetchCycle(): FetchCycle | null {
    if (this.fullFetchQueued) {
      const options = this.fullFetchQueued
      this.fullFetchQueued = null
      return (signal) => this.runFetchAllCycle(signal, options)
    }
    if (this.codexOnlyFetchQueued) {
      const allowDisabled = this.codexOnlyFetchQueued === 'allow-disabled'
      this.codexOnlyFetchQueued = false
      return (signal) => this.runFetchCodexOnlyCycle(signal, { allowDisabled })
    }
    if (this.claudeOnlyFetchQueued) {
      const allowDisabled = this.claudeOnlyFetchQueued === 'allow-disabled'
      this.claudeOnlyFetchQueued = false
      return (signal) => this.runFetchClaudeOnlyCycle(signal, { force: true, allowDisabled })
    }
    if (this.kimiOnlyFetchQueued) {
      const allowDisabled = this.kimiOnlyFetchQueued === 'allow-disabled'
      this.kimiOnlyFetchQueued = false
      this.missingKimiFetchQueued = false
      return (signal) => this.runFetchKimiOnlyCycle(signal, { allowDisabled })
    }
    for (const flag of BOOLEAN_QUEUED_FLAGS) {
      if (this[flag]) {
        this[flag] = false
        return (s) => this.runFlaggedCycle(flag, s, true)
      }
    }
    if (this.missingKimiFetchQueued) {
      this.missingKimiFetchQueued = false
      if (this.canRunQueuedKimiFetch()) {
        return (signal) => this.runFetchKimiOnlyCycle(signal)
      }
    }
    return null
  }
}
