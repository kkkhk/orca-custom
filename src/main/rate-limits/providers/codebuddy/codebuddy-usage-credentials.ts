import { createHmac, randomBytes } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  openLocalRegularFile,
  readLocalFileBounded
} from '../../../filesystem/local-file-io/local-regular-file-read'
import { isENOENT } from '../../../filesystem/local-file-io/filesystem-path-containment'
import { resolveAbsoluteDirOverride } from '../../../../shared/file-access/absolute-dir-override'

export type CodeBuddyUsageRegion = 'global' | 'cn'

export type CodeBuddyEndpointHost = 'codebuddy.ai' | 'codebuddy.cn'

export type CodeBuddyReadOnlyCredential = {
  readonly region: CodeBuddyUsageRegion
  /** 配置目录来源（如 ~/.codebuddy 或 ~/.codebuddy-cn），仅用于归因标识 */
  readonly configDir: string
  /** 站点基础域名：codebuddy.ai 或 codebuddy.cn */
  readonly endpointHost: CodeBuddyEndpointHost
  /** 只读配额接口地址（经 https 与域名白名单校验） */
  readonly quotaUrl: string
  /** 内存态只读 Bearer/Session 令牌，严禁落盘、严禁记入日志或传往 Renderer */
  readonly accessToken: string
  /** 凭证指纹（HMAC-SHA256 截断），用于检测刷新期间用户是否切换了账号 */
  readonly authProvenance: string
  readonly credentialFilePath: string
}

export type CodeBuddyCredentialDiscoveryOptions = {
  homeDir?: string
  env?: Readonly<Record<string, string | undefined>>
  platform?: NodeJS.Platform
  globalConfigDir?: string
  cnConfigDir?: string
}

const MAX_CREDENTIAL_FILE_BYTES = 256 * 1024
const CREDENTIAL_IDENTITY_KEY = randomBytes(32)
const CREDENTIAL_CANDIDATE_FILES = [
  'auth.json',
  'credentials.json',
  'session.json',
  'settings.json'
] as const

const DEFAULT_QUOTA_URLS: Record<CodeBuddyUsageRegion, string> = {
  global: 'https://www.codebuddy.ai/api/v1/user/quota',
  cn: 'https://www.codebuddy.cn/api/v1/user/quota'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readEnvCaseInsensitive(
  env: Readonly<Record<string, string | undefined>>,
  targetKey: string,
  platform: NodeJS.Platform
): string | undefined {
  if (platform !== 'win32') {
    return env[targetKey]
  }
  const upper = targetKey.toUpperCase()
  for (const [key, value] of Object.entries(env)) {
    if (key.toUpperCase() === upper && value !== undefined) {
      return value
    }
  }
  return env[targetKey]
}

function trailingFolderName(pathValue: string): string {
  const trimmed = pathValue.trim().replace(/[\\/]+$/u, '')
  if (!trimmed) {
    return ''
  }
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return (idx === -1 ? trimmed : trimmed.slice(idx + 1)).toLowerCase()
}

export function resolveCodeBuddyUsageConfigDirs(
  options: CodeBuddyCredentialDiscoveryOptions = {}
): Record<CodeBuddyUsageRegion, string> {
  const platform = options.platform ?? process.platform
  const homeDir = options.homeDir ?? homedir()
  const env = options.env ?? process.env
  const defaultGlobal = join(homeDir, '.codebuddy')
  const defaultCn = join(homeDir, '.codebuddy-cn')
  const envDir = readEnvCaseInsensitive(env, 'CODEBUDDY_CONFIG_DIR', platform)?.trim()
  const envCnDir = readEnvCaseInsensitive(env, 'CODEBUDDY_CN_CONFIG_DIR', platform)?.trim()
  const envTrailing = envDir ? trailingFolderName(envDir) : ''

  const globalDir =
    options.globalConfigDir ??
    (envDir && envTrailing !== '.codebuddy-cn'
      ? resolveAbsoluteDirOverride(envDir, defaultGlobal)
      : defaultGlobal)
  const cnDir =
    options.cnConfigDir ??
    (envCnDir
      ? resolveAbsoluteDirOverride(envCnDir, defaultCn)
      : envDir && envTrailing === '.codebuddy-cn'
        ? resolveAbsoluteDirOverride(envDir, defaultCn)
        : defaultCn)

  return { global: globalDir, cn: cnDir }
}

function isAllowedCodeBuddyHost(hostname: string, endpointHost: CodeBuddyEndpointHost): boolean {
  const lower = hostname.toLowerCase()
  return lower === endpointHost || lower.endsWith(`.${endpointHost}`)
}

function resolveRegionQuotaUrl(
  rawUrl: unknown,
  region: CodeBuddyUsageRegion,
  endpointHost: CodeBuddyEndpointHost
): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return DEFAULT_QUOTA_URLS[region]
  }
  try {
    const parsed = new URL(rawUrl.trim())
    if (
      parsed.protocol !== 'https:' ||
      !isAllowedCodeBuddyHost(parsed.hostname, endpointHost) ||
      (parsed.port !== '' && parsed.port !== '443')
    ) {
      return DEFAULT_QUOTA_URLS[region]
    }
    return parsed.toString()
  } catch {
    return DEFAULT_QUOTA_URLS[region]
  }
}

function extractTokenString(record: Record<string, unknown>): string | null {
  const directCandidates = [
    record.accessToken,
    record.access_token,
    record.token,
    record.sessionToken,
    record.session_token
  ]
  for (const candidate of directCandidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim()
      if (trimmed && !/[\r\n]/u.test(trimmed)) {
        return trimmed
      }
    }
  }
  for (const nestedKey of ['oauth', 'auth', 'session', 'credentials']) {
    const nested = record[nestedKey]
    if (isRecord(nested)) {
      const token = extractTokenString(nested)
      if (token) {
        return token
      }
    }
  }
  return null
}

function computeAuthProvenance(
  region: CodeBuddyUsageRegion,
  configDir: string,
  endpointHost: CodeBuddyEndpointHost,
  accessToken: string
): string {
  return createHmac('sha256', CREDENTIAL_IDENTITY_KEY)
    .update(JSON.stringify([region, configDir, endpointHost, accessToken]))
    .digest('hex')
    .slice(0, 32)
}

async function readLocalRegularJsonSafely(
  filePath: string
): Promise<Record<string, unknown> | null> {
  let linkStats
  try {
    linkStats = await lstat(filePath)
  } catch (error) {
    if (isENOENT(error)) {
      return null
    }
    return null
  }
  // 拒绝符号链接穿越，严格仅读取正规文件
  if (linkStats.isSymbolicLink() || !linkStats.isFile()) {
    return null
  }
  const { handle, stats } = await openLocalRegularFile(filePath).catch(() => ({
    handle: null,
    stats: null
  }))
  if (!handle || !stats) {
    return null
  }
  try {
    const bytes = await readLocalFileBounded(handle, MAX_CREDENTIAL_FILE_BYTES, stats.size)
    const parsed: unknown = JSON.parse(bytes.toString('utf8'))
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  } finally {
    await handle.close().catch(() => undefined)
  }
}

async function readRegionCredential(
  region: CodeBuddyUsageRegion,
  configDir: string
): Promise<CodeBuddyReadOnlyCredential | null> {
  const endpointHost: CodeBuddyEndpointHost = region === 'global' ? 'codebuddy.ai' : 'codebuddy.cn'
  for (const fileName of CREDENTIAL_CANDIDATE_FILES) {
    const filePath = join(configDir, fileName)
    const record = await readLocalRegularJsonSafely(filePath)
    if (!record) {
      continue
    }
    const accessToken = extractTokenString(record)
    if (!accessToken) {
      continue
    }
    const quotaUrl = resolveRegionQuotaUrl(
      record.quotaUrl ?? record.usageUrl ?? record.apiBaseUrl,
      region,
      endpointHost
    )
    return {
      region,
      configDir,
      endpointHost,
      quotaUrl,
      accessToken,
      authProvenance: computeAuthProvenance(region, configDir, endpointHost, accessToken),
      credentialFilePath: filePath
    }
  }
  return null
}

/** 绝对只读读取 CodeBuddy 国际版与国内版当前有效本地凭证快照。 */
export async function readCodeBuddyUsageCredentials(
  options: CodeBuddyCredentialDiscoveryOptions = {}
): Promise<CodeBuddyReadOnlyCredential[]> {
  const dirs = resolveCodeBuddyUsageConfigDirs(options)
  const [globalCred, cnCred] = await Promise.all([
    readRegionCredential('global', dirs.global),
    readRegionCredential('cn', dirs.cn)
  ])
  return [globalCred, cnCred].filter((cred): cred is CodeBuddyReadOnlyCredential => cred !== null)
}
