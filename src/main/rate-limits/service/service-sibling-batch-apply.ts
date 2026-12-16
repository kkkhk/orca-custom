import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  resolveCodeBuddyCycleState,
  startCodeBuddyUsageFetch
} from './service-codebuddy-usage-fetch'
import { startCopilotUsageFetch } from './service-copilot-usage-fetch'
import { resolveDeepSeekCycleState, startDeepSeekUsageFetch } from './service-deepseek-usage-fetch'
import { resolveMuseCycleState, startMuseUsageFetch } from './service-muse-usage-fetch'
import {
  settleSiblingProviderResult,
  type SettledProviderResult
} from './service-sibling-provider-result'
import type {
  DeepSeekResolvedConfig,
  GatedUsageProvider,
  InternalRateLimitState
} from './service-types'

export type SiblingBatchHost = {
  signal: AbortSignal
  force?: boolean
  getState: () => InternalRateLimitState
  updateState: (next: InternalRateLimitState) => void
  isProviderUsageEnabled: (provider: GatedUsageProvider) => boolean
  providerUsageAbortSignal: (provider: GatedUsageProvider) => AbortSignal
  hasDisabledMuseOverride: () => boolean
  withFetchingStatus: (
    previous: ProviderRateLimits | null,
    provider: GatedUsageProvider
  ) => ProviderRateLimits
  resolveDeepSeekConfig: () => Promise<DeepSeekResolvedConfig>
  getDeepSeekFetchGeneration: () => number
  getLastDeepSeekConfigHash: () => string
  onDeepSeekConfigChanged: (nextHash: string) => void
  copilotUsageHost: () => Parameters<typeof startCopilotUsageFetch>[0]
  applyStalePolicy: (
    fresh: ProviderRateLimits,
    previous: ProviderRateLimits | null
  ) => ProviderRateLimits
  trackActiveFailureStreak: (provider: GatedUsageProvider, reading: ProviderRateLimits) => void
}

/** 启动与全量拉取并发执行的 Muse/DeepSeek/Copilot/CodeBuddy 任务，并在结束时一次性合入状态。 */
export function launchSiblingBatchFetches(host: SiblingBatchHost) {
  const initialState = host.getState()
  const museBeforeFetch = initialState.muse
  const museEnabled = host.isProviderUsageEnabled('muse')
  const museProviderSignal = host.providerUsageAbortSignal('muse')
  const museCycle = new AbortController()
  const museResultPromise = startMuseUsageFetch({
    signal: AbortSignal.any([host.signal, museProviderSignal, museCycle.signal]),
    enabled: museEnabled,
    previous: museBeforeFetch,
    hasDisabledMuseOverride: host.hasDisabledMuseOverride(),
    withFetchingStatus: (prev) => host.withFetchingStatus(prev, 'muse'),
    onBeforeFetch: (muse) => host.updateState({ ...host.getState(), muse })
  })

  const deepseekBeforeFetch = initialState.deepseek
  const deepseekProviderSignal = host.providerUsageAbortSignal('deepseek')
  const deepseekCycle = new AbortController()
  const deepseekTask = startDeepSeekUsageFetch({
    signal: AbortSignal.any([host.signal, deepseekProviderSignal, deepseekCycle.signal]),
    enabled: host.isProviderUsageEnabled('deepseek'),
    rateLimitedUntilMs: !host.force ? deepseekBeforeFetch?.usageMetadata?.retryAtMs : undefined,
    previous: deepseekBeforeFetch,
    resolveConfig: () => host.resolveDeepSeekConfig(),
    getGeneration: () => host.getDeepSeekFetchGeneration(),
    getLastConfigHash: () => host.getLastDeepSeekConfigHash(),
    onConfigChanged: host.onDeepSeekConfigChanged,
    withFetchingStatus: (prev) => host.withFetchingStatus(prev, 'deepseek'),
    onBeforeFetch: (deepseek) => host.updateState({ ...host.getState(), deepseek }),
    getCurrent: () => host.getState().deepseek
  })

  const copilotTask = startCopilotUsageFetch(host.copilotUsageHost(), host.signal)

  const codebuddyBeforeFetch = initialState.codebuddy
  const codebuddyEnabled = host.isProviderUsageEnabled('codebuddy')
  const codebuddyProviderSignal = host.providerUsageAbortSignal('codebuddy')
  const codebuddyCycle = new AbortController()
  const codebuddyResultPromise = startCodeBuddyUsageFetch({
    signal: AbortSignal.any([host.signal, codebuddyProviderSignal, codebuddyCycle.signal]),
    enabled: codebuddyEnabled,
    previous: codebuddyBeforeFetch,
    withFetchingStatus: (prev) => host.withFetchingStatus(prev, 'codebuddy'),
    onBeforeFetch: (codebuddy) => host.updateState({ ...host.getState(), codebuddy })
  })

  return {
    abortAndAwait: async (): Promise<void> => {
      museCycle.abort()
      deepseekCycle.abort()
      codebuddyCycle.abort()
      copilotTask.abort()
      await Promise.all([
        museResultPromise,
        deepseekTask.promise,
        copilotTask.promise,
        codebuddyResultPromise
      ])
      deepseekTask.restoreIfAborted()
    },
    restoreDeepSeekIfAborted: (): void => {
      deepseekTask.restoreIfAborted()
    },
    finishAndPublish: async (options: {
      previousState: InternalRateLimitState
      grokDisabled: boolean
      isCurrentGrok: boolean
      grokResultPromise: Promise<SettledProviderResult>
    }): Promise<void> => {
      const [grokSettled, museSettled, deepseekFetch, copilotSettled, codebuddySettled] =
        await Promise.all([
          options.grokResultPromise,
          museResultPromise,
          deepseekTask.promise,
          copilotTask.promise,
          codebuddyResultPromise
        ])
      if (host.signal.aborted) {
        deepseekTask.restoreIfAborted()
        return
      }
      const currentState = host.getState()
      const shouldApplyGrok = !options.grokDisabled && options.isCurrentGrok
      const grok = settleSiblingProviderResult('grok', grokSettled)
      if (shouldApplyGrok) {
        host.trackActiveFailureStreak('grok', grok)
      }
      const muse = resolveMuseCycleState({
        museEnabledAtStart: museEnabled,
        museEnabledNow: host.isProviderUsageEnabled('muse'),
        aborted: museProviderSignal.aborted,
        settled: museSettled,
        beforeFetch: museBeforeFetch,
        current: currentState.muse,
        hasDisabledMuseOverride: host.hasDisabledMuseOverride(),
        applyStalePolicy: host.applyStalePolicy,
        onSettled: (reading) => host.trackActiveFailureStreak('muse', reading)
      })
      const codebuddy = resolveCodeBuddyCycleState({
        codebuddyEnabledAtStart: codebuddyEnabled,
        codebuddyEnabledNow: host.isProviderUsageEnabled('codebuddy'),
        aborted: codebuddyProviderSignal.aborted,
        settled: codebuddySettled,
        beforeFetch: codebuddyBeforeFetch,
        current: currentState.codebuddy,
        applyStalePolicy: host.applyStalePolicy,
        onSettled: (reading) => host.trackActiveFailureStreak('codebuddy', reading)
      })
      const deepseek = resolveDeepSeekCycleState({
        enabledNow: host.isProviderUsageEnabled('deepseek'),
        aborted: deepseekProviderSignal.aborted,
        currentGeneration: host.getDeepSeekFetchGeneration(),
        fetchGeneration: deepseekFetch.generation,
        configChanged: deepseekFetch.configChanged,
        skipped: deepseekFetch.skipped,
        settled: deepseekFetch.settled,
        beforeFetch: deepseekBeforeFetch,
        current: currentState.deepseek,
        applyStalePolicy: host.applyStalePolicy,
        onSettled: (reading) => host.trackActiveFailureStreak('deepseek', reading)
      })
      host.updateState({
        ...currentState,
        grok: shouldApplyGrok
          ? host.applyStalePolicy(grok, options.previousState.grok)
          : currentState.grok,
        muse,
        deepseek,
        copilot: copilotTask.resolve(copilotSettled),
        codebuddy
      })
    }
  }
}
