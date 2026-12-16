import { createHash } from 'node:crypto'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import {
  settleSiblingProviderFetch,
  settleSiblingProviderResult,
  type SettledProviderResult
} from './service-sibling-provider-result'
import type { DeepSeekResolvedConfig } from './service-types'

export function hashDeepSeekConfig(result: DeepSeekResolvedConfig): string {
  const { apiKey, source } = result.config
  return apiKey
    ? `${source ?? 'saved'}|${createHash('sha256').update(apiKey).digest('hex')}`
    : (result.error ?? '')
}

/** 执行单次 DeepSeek 余额周期刷新并校验配置代际冲突。 */
export async function executeDeepSeekOnlyCycle(host: {
  signal: AbortSignal
  force?: boolean
  isEnabled: () => boolean
  providerSignal: AbortSignal
  getGeneration: () => number
  bumpGeneration: (hash: string) => void
  getLastHash: () => string
  resolveConfig: () => Promise<DeepSeekResolvedConfig>
  getPrevious: () => ProviderRateLimits | null
  withFetchingStatus: (previous: ProviderRateLimits | null) => ProviderRateLimits
  updateDeepSeek: (next: ProviderRateLimits) => void
  trackFailureStreak: (reading: ProviderRateLimits) => void
  applyStalePolicy: (
    fresh: ProviderRateLimits,
    previous: ProviderRateLimits | null
  ) => ProviderRateLimits
}): Promise<void> {
  if (host.signal.aborted || (!host.force && !host.isEnabled())) {
    return
  }
  const fetchSignal = host.force ? host.signal : AbortSignal.any([host.signal, host.providerSignal])
  const genAtStart = host.getGeneration()
  const resolved = await host.resolveConfig()
  const stillValid = () =>
    !host.signal.aborted && (host.force || (!host.providerSignal.aborted && host.isEnabled()))
  if (!stillValid() || genAtStart !== host.getGeneration()) {
    return
  }
  const nextHash = hashDeepSeekConfig(resolved)
  const configChanged = nextHash !== host.getLastHash()
  if (configChanged) {
    host.bumpGeneration(nextHash)
  }
  const generation = host.getGeneration()
  const previous = host.getPrevious()
  host.updateDeepSeek(host.withFetchingStatus(configChanged ? null : previous))
  const settled = await fetchDeepSeekFromConfig(resolved, fetchSignal)
  if (!stillValid() || generation !== host.getGeneration()) {
    return
  }
  const deepseek = settleSiblingProviderResult('deepseek', settled)
  host.trackFailureStreak(deepseek)
  host.updateDeepSeek(configChanged ? deepseek : host.applyStalePolicy(deepseek, previous))
}

function makeDeepSeekCredentialError(message: string): ProviderRateLimits {
  return {
    provider: 'deepseek',
    session: null,
    weekly: null,
    monthly: null,
    prepaidBalance: null,
    updatedAt: Date.now(),
    error: message,
    status: 'error',
    usageMetadata: { failureKind: 'keychain-unavailable', source: 'web' }
  }
}

export function fetchDeepSeekFromConfig(
  resolved: DeepSeekResolvedConfig,
  signal: AbortSignal
): Promise<SettledProviderResult> {
  if (resolved.error) {
    return settleSiblingProviderFetch(Promise.resolve(makeDeepSeekCredentialError(resolved.error)))
  }
  return settleSiblingProviderFetch(
    import('../providers/deepseek/deepseek-fetcher').then(({ fetchDeepSeekUsage }) =>
      signal.aborted
        ? providerDisabledUsageSnapshot('deepseek')
        : fetchDeepSeekUsage(resolved.config.apiKey || null, resolved.config.source, signal)
    )
  )
}

export function startDeepSeekUsageFetch(options: {
  signal: AbortSignal
  enabled: boolean
  rateLimitedUntilMs?: number
  previous: ProviderRateLimits | null
  resolveConfig: () => Promise<DeepSeekResolvedConfig>
  getGeneration: () => number
  getLastConfigHash: () => string
  onConfigChanged: (nextHash: string) => void
  withFetchingStatus: (previous: ProviderRateLimits | null) => ProviderRateLimits
  onBeforeFetch: (beforeFetch: ProviderRateLimits | null) => void
  getCurrent: () => ProviderRateLimits | null
}): {
  promise: Promise<{
    settled: SettledProviderResult
    generation: number
    configChanged: boolean
    skipped: boolean
  }>
  restoreIfAborted: () => void
} {
  let publishedGen: number | null = null
  const restoreIfAborted = (): void => {
    if (
      publishedGen !== null &&
      publishedGen === options.getGeneration() &&
      options.getCurrent()?.status === 'fetching'
    ) {
      options.onBeforeFetch(options.previous)
    }
  }
  if (!options.enabled) {
    const disabled = providerDisabledUsageSnapshot('deepseek')
    if (disabled !== options.previous) {
      options.onBeforeFetch(disabled)
    }
    return {
      promise: Promise.resolve({
        settled: { status: 'fulfilled', value: disabled },
        generation: options.getGeneration(),
        configChanged: false,
        skipped: true
      }),
      restoreIfAborted
    }
  }
  const genAtStart = options.getGeneration()
  const promise = options.resolveConfig().then(async (resolved) => {
    if (options.signal.aborted || genAtStart !== options.getGeneration()) {
      return {
        settled: {
          status: 'fulfilled' as const,
          value: providerDisabledUsageSnapshot('deepseek')
        },
        generation: genAtStart,
        configChanged: false,
        skipped: true
      }
    }
    const nextHash = hashDeepSeekConfig(resolved)
    const configChanged = nextHash !== options.getLastConfigHash()
    // Respect an active Retry-After hold only while credentials are unchanged; cross-process forget/rotation clears it.
    if (!configChanged && options.rateLimitedUntilMs && Date.now() < options.rateLimitedUntilMs) {
      return {
        settled: {
          status: 'fulfilled' as const,
          value: options.previous ?? providerDisabledUsageSnapshot('deepseek')
        },
        generation: genAtStart,
        configChanged: false,
        skipped: true
      }
    }
    if (configChanged) {
      options.onConfigChanged(nextHash)
    }
    const generation = options.getGeneration()
    const before = options.withFetchingStatus(configChanged ? null : options.previous)
    publishedGen = generation
    options.onBeforeFetch(before)
    const settled = await fetchDeepSeekFromConfig(resolved, options.signal)
    return { settled, generation, configChanged, skipped: false }
  })
  return { promise, restoreIfAborted }
}

export function resolveDeepSeekCycleState(options: {
  enabledNow: boolean
  aborted: boolean
  currentGeneration: number
  fetchGeneration: number
  configChanged: boolean
  skipped: boolean
  settled: SettledProviderResult
  beforeFetch: ProviderRateLimits | null
  current: ProviderRateLimits | null
  applyStalePolicy: (
    fresh: ProviderRateLimits,
    previous: ProviderRateLimits | null
  ) => ProviderRateLimits
  onSettled: (reading: ProviderRateLimits) => void
}): ProviderRateLimits | null {
  if (!options.enabledNow) {
    return providerDisabledUsageSnapshot('deepseek')
  }
  const shouldApply =
    !options.skipped && !options.aborted && options.fetchGeneration === options.currentGeneration
  if (!shouldApply) {
    return options.current
  }
  const reading = settleSiblingProviderResult('deepseek', options.settled)
  options.onSettled(reading)
  return options.configChanged ? reading : options.applyStalePolicy(reading, options.beforeFetch)
}
