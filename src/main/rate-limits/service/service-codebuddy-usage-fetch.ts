import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import { hasKnownProvenanceChange } from './service-result-policy'
import {
  settleSiblingProviderFetch,
  settleSiblingProviderResult,
  type SettledProviderResult
} from './service-sibling-provider-result'

export function startCodeBuddyUsageFetch(options: {
  signal: AbortSignal
  enabled: boolean
  previous: ProviderRateLimits | null
  withFetchingStatus: (previous: ProviderRateLimits | null) => ProviderRateLimits
  onBeforeFetch: (beforeFetch: ProviderRateLimits) => void
}): Promise<SettledProviderResult> {
  const beforeFetch = options.enabled
    ? options.withFetchingStatus(options.previous)
    : providerDisabledUsageSnapshot('codebuddy')
  if (beforeFetch !== options.previous) {
    options.onBeforeFetch(beforeFetch)
  }
  return settleSiblingProviderFetch(
    options.enabled
      ? import('../providers/codebuddy/codebuddy-usage-fetcher').then(
          ({ fetchCodeBuddyRateLimits }) => fetchCodeBuddyRateLimits({ signal: options.signal })
        )
      : Promise.resolve(beforeFetch)
  )
}

export function resolveCodeBuddyCycleState(options: {
  codebuddyEnabledAtStart: boolean
  codebuddyEnabledNow: boolean
  aborted: boolean
  settled: SettledProviderResult
  beforeFetch: ProviderRateLimits | null
  current: ProviderRateLimits | null
  applyStalePolicy: (
    fresh: ProviderRateLimits,
    previous: ProviderRateLimits | null
  ) => ProviderRateLimits
  onSettled: (reading: ProviderRateLimits) => void
}): ProviderRateLimits | null {
  const shouldApply =
    options.codebuddyEnabledAtStart && options.codebuddyEnabledNow && !options.aborted
  const codebuddy = settleSiblingProviderResult('codebuddy', options.settled)
  if (shouldApply) {
    options.onSettled(codebuddy)
  }
  if (!options.codebuddyEnabledNow) {
    return providerDisabledUsageSnapshot('codebuddy')
  }
  return shouldApply ? options.applyStalePolicy(codebuddy, options.beforeFetch) : options.current
}

/** 独立执行单次 CodeBuddy 额度刷新周期。 */
export async function executeCodeBuddyOnlyCycle(host: {
  signal: AbortSignal
  force?: boolean
  isEnabled: () => boolean
  providerSignal: AbortSignal
  getPrevious: () => ProviderRateLimits | null
  withFetchingStatus: (previous: ProviderRateLimits | null) => ProviderRateLimits
  updateCodeBuddy: (next: ProviderRateLimits) => void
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
  const previous = host.getPrevious()
  host.updateCodeBuddy(host.withFetchingStatus(previous))
  const settled = await settleSiblingProviderFetch(
    import('../providers/codebuddy/codebuddy-usage-fetcher').then(({ fetchCodeBuddyRateLimits }) =>
      fetchCodeBuddyRateLimits({ signal: fetchSignal })
    )
  )
  if (host.signal.aborted || (!host.force && (host.providerSignal.aborted || !host.isEnabled()))) {
    return
  }
  const codebuddy = settleSiblingProviderResult('codebuddy', settled)
  host.trackFailureStreak(codebuddy)
  const accountChanged = hasKnownProvenanceChange(previous, codebuddy)
  host.updateCodeBuddy(accountChanged ? codebuddy : host.applyStalePolicy(codebuddy, previous))
}
