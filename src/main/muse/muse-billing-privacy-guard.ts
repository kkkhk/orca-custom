import {
  DEFAULT_MUSE_MODE_POLICY,
  IMPLICIT_PAID_API_ENV_KEYS,
  type MuseModePolicySettings,
  type MusePrivacyMode
} from '../../shared/agent-accounts/muse/muse-mode-policy'
import { isValidEnvironmentVariableName } from '../../shared/shell/launch/environment-overlay'

export type MuseLaunchGuardResult =
  | {
      ok: true
      privacyMode: MusePrivacyMode
      cliArgs: readonly ['--contributor-mode', 'off' | 'on']
      allowPaidApiFallback: boolean
    }
  | {
      ok: false
      code: 'muse_privacy_mode_unconfirmed'
      message: string
    }

export type MuseQuotaFailureEvaluation =
  | {
      action: 'abort'
      allowPaidApiRetry: false
      reasonCode: 'paid_api_fallback_locked'
      userMessage: string
    }
  | {
      action: 'allow-explicit-fallback'
      allowPaidApiRetry: true
      reasonCode: 'paid_api_fallback_authorized'
      userMessage: string
    }
  | {
      action: 'other-error'
      allowPaidApiRetry: false
      reasonCode: 'non_quota_error'
      userMessage: string
    }

const PAID_API_KEY_UPPER_SET = new Set<string>(IMPLICIT_PAID_API_ENV_KEYS)

let activeMuseModePolicy: MuseModePolicySettings = { ...DEFAULT_MUSE_MODE_POLICY }

export function setActiveMuseModePolicyForLaunch(
  policy: MuseModePolicySettings | null | undefined
): void {
  activeMuseModePolicy = policy
    ? {
        confirmedPrivacyMode: policy.confirmedPrivacyMode ?? null,
        allowPaidApiFallback: policy.allowPaidApiFallback === true
      }
    : { ...DEFAULT_MUSE_MODE_POLICY }
}

export function getActiveMuseModePolicyForLaunch(): MuseModePolicySettings {
  return activeMuseModePolicy
}

/**
 * 强护栏：在启动 Muse ACP / TUI / Bot 前校验隐私模式已由用户显式确认，
 * 绝不静默启用或切换到 Contributor Mode。
 */
export function verifyMuseModeBeforeLaunch(
  policy: Partial<MuseModePolicySettings> | null | undefined = activeMuseModePolicy
): MuseLaunchGuardResult {
  const mode = policy?.confirmedPrivacyMode
  if (mode !== 'standard' && mode !== 'contributor') {
    return {
      ok: false,
      code: 'muse_privacy_mode_unconfirmed',
      message:
        'Please explicitly choose Standard Mode (--contributor-mode off) or Contributor Mode before launching Muse Code.'
    }
  }
  return {
    ok: true,
    privacyMode: mode,
    cliArgs: ['--contributor-mode', mode === 'contributor' ? 'on' : 'off'],
    allowPaidApiFallback: policy?.allowPaidApiFallback === true
  }
}

/** 根据当前护栏策略生成 Muse `--contributor-mode` 参数（仅当已显式确认时返回）。 */
export function resolveMuseContributorArgs(
  policy: Partial<MuseModePolicySettings> | null | undefined = activeMuseModePolicy
): readonly string[] {
  const guard = verifyMuseModeBeforeLaunch(policy)
  if (!guard.ok) {
    return []
  }
  return guard.cliArgs
}

/** 显式断言绝不允许在用户未授权时将 Standard Mode 或未确认状态静默切换为 `--contributor-mode on`。 */
export function assertNoSilentContributorSwitch(
  policy: Partial<MuseModePolicySettings> | null | undefined,
  argv: readonly string[]
): void {
  const idx = argv.indexOf('--contributor-mode')
  const flagValue = idx !== -1 ? argv[idx + 1] : undefined
  if (policy?.confirmedPrivacyMode !== 'contributor' && flagValue === 'on') {
    throw new Error('Forbidden silent switch to Muse Contributor Mode without explicit consent.')
  }
}

/**
 * 当 `allowPaidApiFallback === false`（默认值）时，按大小写无关规则
 * 物理剥离所有隐式按量计费 API Key 环境变量，严禁静默回退按量付费 API。
 */
export function scrubMuseImplicitPaidApiEnv(
  env: Record<string, string | undefined>,
  inherited: NodeJS.ProcessEnv = {},
  allowPaidApiFallback = activeMuseModePolicy.allowPaidApiFallback,
  platform: NodeJS.Platform = process.platform
): string[] {
  const removed = new Set<string>()
  const shouldMatch = (key: string): boolean => {
    const upper = key.toUpperCase()
    return platform === 'win32'
      ? PAID_API_KEY_UPPER_SET.has(upper)
      : PAID_API_KEY_UPPER_SET.has(key) || PAID_API_KEY_UPPER_SET.has(upper)
  }

  for (const key of Object.keys(env)) {
    if (!isValidEnvironmentVariableName(key)) {
      delete env[key]
      continue
    }
    if (!allowPaidApiFallback && shouldMatch(key)) {
      delete env[key]
      removed.add(key)
    }
  }

  if (!allowPaidApiFallback) {
    for (const defaultKey of IMPLICIT_PAID_API_ENV_KEYS) {
      removed.add(defaultKey)
    }
    for (const key of Object.keys(inherited)) {
      if (shouldMatch(key)) {
        removed.add(key)
      }
    }
  }

  return [...removed]
}

/** 若禁止按量付费 API 回退，则从隔离 settings.json 副本中移除 apiKey 字段。 */
export function stripPaidApiKeyFromMuseSettings(
  rawJson: string,
  allowPaidApiFallback: boolean
): string {
  if (allowPaidApiFallback) {
    return rawJson
  }
  try {
    const parsed: unknown = JSON.parse(rawJson)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return rawJson
    }
    const clone: Record<string, unknown> = { ...parsed }
    delete clone.apiKey
    delete clone.api_key
    delete clone.paidApiKey
    delete clone.paid_api_key
    return JSON.stringify(clone, null, 2)
  } catch {
    return rawJson
  }
}

/** 判定 Muse 配额耗尽错误：未显式允许回退时一律硬中止，严禁重试付费 API。 */
export function evaluateMuseQuotaError(input: {
  statusCode?: number
  errorCode?: string
  message?: string
  allowPaidApiFallback: boolean
}): MuseQuotaFailureEvaluation {
  const normalizedCode = input.errorCode?.toLowerCase() ?? ''
  const normalizedMsg = input.message?.toLowerCase() ?? ''
  const isQuotaExhausted =
    input.statusCode === 429 ||
    normalizedCode === 'allowance_exhausted' ||
    normalizedCode === 'quota_exceeded' ||
    normalizedCode === 'insufficient_quota' ||
    /\b(allowance[_ ]exhausted|quota[_ ]exceeded|insufficient[_ ]quota|rate[_ ]limit)\b/i.test(
      normalizedMsg
    )

  if (!isQuotaExhausted) {
    return {
      action: 'other-error',
      allowPaidApiRetry: false,
      reasonCode: 'non_quota_error',
      userMessage: input.message ?? 'Muse request failed.'
    }
  }

  if (!input.allowPaidApiFallback) {
    return {
      action: 'abort',
      allowPaidApiRetry: false,
      reasonCode: 'paid_api_fallback_locked',
      userMessage:
        'Subscription allowance exhausted; pay-as-you-go API fallback is locked to prevent unexpected charges.'
    }
  }

  return {
    action: 'allow-explicit-fallback',
    allowPaidApiRetry: true,
    reasonCode: 'paid_api_fallback_authorized',
    userMessage: 'Subscription allowance exhausted; switching to authorized pay-as-you-go API.'
  }
}
