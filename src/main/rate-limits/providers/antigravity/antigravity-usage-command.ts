import { TUI_AGENT_CONFIG } from '../../../../shared/agent-launch/catalog/tui-agent-config'

// agy 1.5.22+ `usage` uses silent auth only; 淘汰 1.5.22 之前可能触发浏览器授权与计费的 `-p /usage` 回退。
const MIN_USAGE_SUBCOMMAND_VERSION = '1.5.22'

export const ANTIGRAVITY_USAGE_SUBCOMMAND_ARGS: readonly string[] = [
  'usage',
  '--output-format',
  'json'
]

export function antigravityUsageArgsForVersion(_version?: string): readonly string[] {
  return ANTIGRAVITY_USAGE_SUBCOMMAND_ARGS
}

// Warm macOS reads take 2.1–2.6s; allow cold binary self-check too. Fetch has its own promise, so slow reads do not block cycle.
export const ANTIGRAVITY_USAGE_TIMEOUT_MS = 30_000

// Disable background updater to avoid Windows console/focus theft (#27390) and CLI updates during quota probes; agy 1.4.2 requires true, not 1.
export const ANTIGRAVITY_PROBE_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } as const

// 强制要求 >= 1.5.22，淘汰 `-p /usage` print-mode 回退，仅走只读 `usage --output-format json`。
export const ANTIGRAVITY_MIN_USAGE_VERSION = MIN_USAGE_SUBCOMMAND_VERSION

// Version probe spends no quota and starts no conversation.
export const ANTIGRAVITY_VERSION_ARGS: readonly string[] = ['--version']

// Bound version probe so wedged CLI cannot stall every quota cycle.
export const ANTIGRAVITY_VERSION_TIMEOUT_MS = 5_000

// Each interactive sign-in read opens a browser (#26484); only a refresh or native credential change lifts this hold.
export const ANTIGRAVITY_SIGN_IN_HOLD_RETRY_AT_MS = Number.MAX_SAFE_INTEGER

/** Cap on captured output; the envelope is a single JSON line well under a kilobyte. */
export const ANTIGRAVITY_USAGE_MAX_OUTPUT_BYTES = 512 * 1024

/** Origins agy /usage queries (quota + OAuth token refresh) for OS/PAC system proxy lookup. */
export const ANTIGRAVITY_USAGE_PROXY_PROBE_URLS: readonly string[] = [
  'https://daily-cloudcode-pa.googleapis.com/',
  'https://oauth2.googleapis.com/'
]

// Use same Antigravity binary name as command detection.
export function antigravityCommandName(): string {
  return TUI_AGENT_CONFIG.antigravity.detectCmd
}

// 非活跃账号后台定时刷新已全面合规禁用，仅刷新当前用户显式激活的账号额度。
export function supportsInactiveAntigravityUsageOnPlatform(
  _platform: NodeJS.Platform = process.platform
): boolean {
  return false
}
