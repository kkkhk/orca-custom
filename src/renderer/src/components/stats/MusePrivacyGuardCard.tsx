import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { Button } from '../ui/button'
import {
  DEFAULT_MUSE_MODE_POLICY,
  normalizeMuseModePolicy,
  type MuseModePolicySettings,
  type MusePrivacyMode
} from '../../../../shared/agent-accounts/muse/muse-mode-policy'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { useTranslate } from '@/i18n/use-translate'

/** 展示当前 Muse Code 隐私运行模式（Standard / Contributor）与付费 API 回退锁定状态，要求用户显式确认。 */
export function MusePrivacyGuardCard(): React.JSX.Element {
  const t = useTranslate()
  const rawPolicy = useAppStoreKey('settings', (settings) => settings?.museModePolicy)
  const policy: MuseModePolicySettings =
    normalizeMuseModePolicy(rawPolicy) ?? DEFAULT_MUSE_MODE_POLICY

  const setPrivacyMode = (mode: MusePrivacyMode): void => {
    void appStoreActions.updateSettings({
      museModePolicy: {
        ...policy,
        confirmedPrivacyMode: mode
      }
    })
  }

  const togglePaidApiFallback = (): void => {
    void appStoreActions.updateSettings({
      museModePolicy: {
        ...policy,
        allowPaidApiFallback: !policy.allowPaidApiFallback
      }
    })
  }

  const unconfirmed = policy.confirmedPrivacyMode === null
  const isContributor = policy.confirmedPrivacyMode === 'contributor'

  return (
    <div className="rounded-lg border border-border bg-card p-3 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          {unconfirmed ? (
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          ) : (
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
          )}
          <div className="space-y-1">
            <p className="font-medium text-foreground">
              {unconfirmed
                ? t(
                    'muse.privacyGuard.unconfirmedTitle',
                    'Muse Code privacy mode confirmation required'
                  )
                : isContributor
                  ? t(
                      'muse.privacyGuard.contributorTitle',
                      'Contributor Mode (--contributor-mode on)'
                    )
                  : t(
                      'muse.privacyGuard.standardTitle',
                      'Standard Privacy Mode (--contributor-mode off)'
                    )}
            </p>
            <p className="text-muted-foreground">
              {t(
                'muse.privacyGuard.paidApiStatus',
                'Paid API fallback is {{status}}. Unconfirmed launches and silent Contributor switches are blocked.',
                {
                  status: policy.allowPaidApiFallback
                    ? t('muse.privacyGuard.enabled', 'explicitly allowed')
                    : t('muse.privacyGuard.locked', 'locked (disabled)')
                }
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={policy.confirmedPrivacyMode === 'standard' ? 'default' : 'outline'}
            onClick={() => setPrivacyMode('standard')}
          >
            {t('muse.privacyGuard.chooseStandard', 'Standard Mode')}
          </Button>
          <Button
            size="sm"
            variant={isContributor ? 'default' : 'outline'}
            onClick={() => setPrivacyMode('contributor')}
          >
            {t('muse.privacyGuard.chooseContributor', 'Contributor Mode')}
          </Button>
          <Button size="sm" variant="ghost" onClick={togglePaidApiFallback}>
            {policy.allowPaidApiFallback
              ? t('muse.privacyGuard.lockPaidFallback', 'Lock paid API fallback')
              : t('muse.privacyGuard.unlockPaidFallback', 'Allow paid API fallback')}
          </Button>
        </div>
      </div>
    </div>
  )
}
