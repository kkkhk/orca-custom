/**
 * Muse 隐私与计费运行模式：
 * - 'standard'：强制传 `--contributor-mode off`，严禁将代码与对话用于模型训练；
 * - 'contributor'：显式传 `--contributor-mode on`，允许共享数据换取 Contributor 额度。
 */
export type MusePrivacyMode = 'standard' | 'contributor'

export type MuseModePolicySettings = {
  /** 用户显式确认的模式；未确认前为 null，触发首次启动阻断式确认 */
  confirmedPrivacyMode: MusePrivacyMode | null
  /**
   * 是否允许在订阅额度耗尽或未登录时回退至按量付费 API Key。
   * 硬性默认 false —— 无用户明确授权时严禁静默回退按量计费 API。
   */
  allowPaidApiFallback: boolean
}

export const DEFAULT_MUSE_MODE_POLICY: MuseModePolicySettings = {
  confirmedPrivacyMode: null,
  allowPaidApiFallback: false
}

export const IMPLICIT_PAID_API_ENV_KEYS = [
  'MUSE_API_KEY',
  'META_API_KEY',
  'LLAMA_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY'
] as const

/** 将持久化配置中的 museModePolicy 归一化，未明确选择时绝不默许开启 contributor 或付费回退。 */
export function normalizeMuseModePolicy(value: unknown): MuseModePolicySettings | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined
  }
  const modeDesc = Object.getOwnPropertyDescriptor(value, 'confirmedPrivacyMode')?.value
  const fallbackDesc = Object.getOwnPropertyDescriptor(value, 'allowPaidApiFallback')?.value
  const confirmedPrivacyMode =
    modeDesc === 'standard' || modeDesc === 'contributor' ? modeDesc : null
  const allowPaidApiFallback = fallbackDesc === true
  return {
    confirmedPrivacyMode,
    allowPaidApiFallback
  }
}
