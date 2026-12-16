import { formatRateLimitUserFacingError } from './rate-limit-user-facing-error'
import type { UsageCopyTranslate } from './usage-copy-translate'
import type { UsageStatusCopySource } from './usage-error-copy'

/** 解析 Claude 用量异常的友好提示文本。 */
export function getClaudeUsageFailureCopy(
  p: UsageStatusCopySource,
  t: UsageCopyTranslate
): string | null {
  switch (p.usageMetadata?.failureKind) {
    case 'deferred-by-live-session':
      return t(
        'auto.components.status.bar.tooltip.3d3c9c0c1f',
        'Claude usage will refresh after the live Claude terminal rotates its credentials.'
      )
    case 'stale-token':
      return t(
        'auto.components.status.bar.tooltip.claude.waiting.message',
        'Claude usage updates the next time Claude runs.'
      )
    case 'refreshable-credentials-without-token':
    case 'delegated-refresh-required':
      return t(
        'auto.components.status.bar.tooltip.42fdd4da1d',
        'Claude sign-in is being refreshed. Agent sessions may still be signed in.'
      )
    case 'missing-scope':
      return formatRateLimitUserFacingError(p.error, t) || p.error
    case 'network':
      return t(
        'auto.components.status.bar.tooltip.c06c1d215d',
        'Claude usage could not be refreshed because the network request failed.'
      )
    case 'keychain-unavailable':
      return t(
        'auto.components.status.bar.tooltip.cabdc2a9e0',
        'Claude sign-in credentials could not be read.'
      )
    case 'missing-credentials':
      return t('accounts.claude.usageSignInMessage', 'This account needs you to sign in again.')
    case 'server':
    case 'parse':
    case 'usage-unavailable':
    case 'cli-unavailable':
      return t(
        'auto.components.status.bar.tooltip.a7517cccb6',
        'Claude usage is unavailable right now.'
      )
    default:
      return null
  }
}
