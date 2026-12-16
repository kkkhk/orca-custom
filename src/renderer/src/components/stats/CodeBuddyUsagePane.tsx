import { useState } from 'react'
import { CalendarClock, Gauge, RefreshCw, ShieldCheck } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip'
import { StatCard } from './StatCard'
import { formatUpdatedAt } from './usage-formatters'
import { formatRateLimitUserFacingError } from '../../../../shared/agent-usage/status-copy/rate-limit-user-facing-error'
import { appStoreActions } from '@/store/actions'

/** CodeBuddy 国际版与国内版只读额度面板 */
export function CodeBuddyUsagePane(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const codebuddy = useAppStoreKey('rateLimits', (rateLimits) => rateLimits.codebuddy)
  const refreshCodeBuddyRateLimits = appStoreActions.refreshCodeBuddyRateLimits
  const [isRefreshing, setIsRefreshing] = useState(false)

  const handleRefresh = (): void => {
    if (isRefreshing) {
      return
    }
    setIsRefreshing(true)
    void refreshCodeBuddyRateLimits().finally(() => setIsRefreshing(false))
  }

  const paneTitle = t('auto.components.stats.CodeBuddyUsagePane.title', 'CodeBuddy quota')
  const isFetching = isRefreshing || codebuddy?.status === 'fetching'
  const buckets = codebuddy?.buckets ?? []
  const hasBuckets = buckets.length > 0

  return (
    <div
      className="space-y-4 rounded-lg border border-border/60 bg-card/30 p-4"
      data-testid="codebuddy-usage-pane"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground">{paneTitle}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatUpdatedAt(codebuddy?.updatedAt ?? null, t, intlLocale)}
            {codebuddy?.error
              ? t('auto.components.stats.CodeBuddyUsagePane.errorJoin', ' • {{value0}}', {
                  value0: formatRateLimitUserFacingError(codebuddy.error, t)
                })
              : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 self-start">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={handleRefresh}
                  disabled={isFetching}
                  aria-label={t(
                    'auto.components.stats.CodeBuddyUsagePane.refreshAria',
                    'Refresh CodeBuddy quota'
                  )}
                >
                  <RefreshCw className={`size-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                {t('auto.components.stats.CodeBuddyUsagePane.refresh', 'Refresh')}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>

      {hasBuckets ? (
        <div className="grid gap-3 md:grid-cols-2">
          {buckets.map((bucket) => (
            <StatCard
              key={bucket.id ?? bucket.name}
              label={
                bucket.resetDescription
                  ? `${bucket.name} (${bucket.resetDescription})`
                  : bucket.name
              }
              value={`${Math.round(bucket.usedPercent)}%`}
              icon={
                bucket.group === 'CN' ? (
                  <CalendarClock className="size-4" />
                ) : (
                  <Gauge className="size-4" />
                )
              }
            />
          ))}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-border/60 bg-card/30 px-4 py-4 text-sm text-muted-foreground">
          {t(
            'auto.components.stats.CodeBuddyUsagePane.emptyDescription',
            'Read-only quota from local CodeBuddy Global (~/.codebuddy) and CodeBuddy China (~/.codebuddy-cn) CLI credentials. Sign in via codebuddy or codebuddy-cn in your terminal to display regional quotas.'
          )}
        </div>
      )}

      <p className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
        <span>
          {t(
            'auto.components.stats.CodeBuddyUsagePane.readOnlyNotice',
            'Strictly read-only: Orca never refreshes or writes back your local CodeBuddy login credentials.'
          )}
        </span>
      </p>

      {codebuddy?.usageMetadata?.authProvenance ? (
        <p className="px-1 text-xs text-muted-foreground">
          {codebuddy.usageMetadata.authProvenance}
        </p>
      ) : null}
    </div>
  )
}
