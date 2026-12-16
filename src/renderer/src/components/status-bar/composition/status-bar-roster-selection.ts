import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { StatusBarItem } from '../../../../../shared/ui-chrome/ui-chrome-types'
import { sortUsageRosterProviders } from '../usage/usage-headline-sections'
import {
  isAntigravityStatusBarItemAvailable,
  isCodeBuddyStatusBarItemAvailable,
  isStatusBarItemAvailable,
  isZcodeStatusBarItemAvailable
} from './status-bar-agent-gating'
import {
  getVisibleUsageProvider,
  type UsageProviderSettings
} from './status-bar-provider-visibility'

/** 聚合状态栏要渲染的有序 Provider 配额条清单。 */
export function selectStatusBarRosterProviders(options: {
  rateLimits: RateLimitState
  usageSettings: Partial<UsageProviderSettings>
  statusBarItems: readonly StatusBarItem[]
  detectedAgentIds: TuiAgent[] | null
}): {
  showClaude: boolean
  showCodex: boolean
  rosterProviders: ProviderRateLimits[]
} {
  const { rateLimits, usageSettings, statusBarItems, detectedAgentIds } = options
  const showCliProvider = (
    id: 'claude' | 'codex' | 'gemini' | 'kimi' | 'grok' | 'muse',
    visible: ProviderRateLimits | null
  ): boolean =>
    visible !== null &&
    statusBarItems.includes(id) &&
    isStatusBarItemAvailable(id, detectedAgentIds)

  const visibleClaude = getVisibleUsageProvider('claude', rateLimits.claude, usageSettings)
  const visibleCodex = getVisibleUsageProvider('codex', rateLimits.codex, usageSettings)
  const visibleGemini = getVisibleUsageProvider('gemini', rateLimits.gemini, usageSettings)
  const visibleKimi = getVisibleUsageProvider('kimi', rateLimits.kimi, usageSettings)
  const visibleAntigravity = getVisibleUsageProvider(
    'antigravity',
    rateLimits.antigravity,
    usageSettings
  )
  const visibleMiniMax = getVisibleUsageProvider('minimax', rateLimits.minimax, usageSettings)
  const visibleGrok = getVisibleUsageProvider('grok', rateLimits.grok, usageSettings)
  const visibleCursor = getVisibleUsageProvider('cursor', rateLimits.cursor, usageSettings)
  const visibleCopilot = getVisibleUsageProvider('copilot', rateLimits.copilot, usageSettings)
  const visibleZcode = getVisibleUsageProvider('zcode', rateLimits.zcode, usageSettings)
  const visibleMuse = getVisibleUsageProvider('muse', rateLimits.muse, usageSettings)
  const visibleDeepSeek = getVisibleUsageProvider('deepseek', rateLimits.deepseek, usageSettings)
  const visibleCodeBuddy = getVisibleUsageProvider('codebuddy', rateLimits.codebuddy, usageSettings)
  const visibleOpencodeGo = getVisibleUsageProvider(
    'opencode-go',
    rateLimits.opencodeGo,
    usageSettings
  )

  const showClaude = showCliProvider('claude', visibleClaude)
  const showCodex = showCliProvider('codex', visibleCodex)
  const rosterProviders = sortUsageRosterProviders(
    [
      showClaude ? visibleClaude : null,
      showCodex ? visibleCodex : null,
      showCliProvider('gemini', visibleGemini) ? visibleGemini : null,
      visibleAntigravity !== null &&
      statusBarItems.includes('antigravity') &&
      isAntigravityStatusBarItemAvailable(
        detectedAgentIds,
        visibleAntigravity,
        rateLimits.antigravityTarget,
        usageSettings.antigravityConfigured
      )
        ? visibleAntigravity
        : null,
      visibleOpencodeGo !== null && statusBarItems.includes('opencode-go')
        ? visibleOpencodeGo
        : null,
      showCliProvider('kimi', visibleKimi) ? visibleKimi : null,
      visibleMiniMax !== null && statusBarItems.includes('minimax') ? visibleMiniMax : null,
      showCliProvider('grok', visibleGrok) ? visibleGrok : null,
      visibleCursor !== null && statusBarItems.includes('cursor') ? visibleCursor : null,
      visibleCopilot !== null && statusBarItems.includes('copilot') ? visibleCopilot : null,
      visibleZcode !== null &&
      statusBarItems.includes('zcode') &&
      isZcodeStatusBarItemAvailable(detectedAgentIds, rateLimits.zcodePlanApiKeyConfigured)
        ? visibleZcode
        : null,
      showCliProvider('muse', visibleMuse) ? visibleMuse : null,
      visibleDeepSeek !== null && statusBarItems.includes('deepseek') ? visibleDeepSeek : null,
      visibleCodeBuddy !== null &&
      statusBarItems.includes('codebuddy') &&
      isCodeBuddyStatusBarItemAvailable(detectedAgentIds, visibleCodeBuddy)
        ? visibleCodeBuddy
        : null
    ].filter((p): p is ProviderRateLimits => p !== null)
  )

  return { showClaude, showCodex, rosterProviders }
}
