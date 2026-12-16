import { join, win32 } from 'node:path'
import {
  providerDiagnostic,
  withProviderDiagnostic
} from '../../shared/agent-session/failures/agent-session-failure'
import { getVersionManagerBinPaths } from '../../shared/shell/command-resolution/node-cli-command-resolution'
import { windowsLocalAppDataBinDirectories } from '../acp/launch/acp-windows-install-directories'

/** 豆包 CLI 官方支持的宿主平台与 CPU 架构矩阵 */
export const DOUBAO_SUPPORTED_TARGETS = ['win32-x64', 'darwin-arm64', 'linux-x64'] as const

export type DoubaoSupportedTarget = (typeof DOUBAO_SUPPORTED_TARGETS)[number]

export type DoubaoPlatformSupportVerdict =
  | { readonly supported: true; readonly target: DoubaoSupportedTarget }
  | {
      readonly supported: false
      readonly actualTarget: string
      /** 面向用户的明确架构不支持诊断文案（如 darwin-x64 / win32-arm64） */
      readonly reason: string
    }

const SUPPORTED_TARGET_SET = new Set<string>(DOUBAO_SUPPORTED_TARGETS)
const SUPPORTED_TARGETS_LABEL = DOUBAO_SUPPORTED_TARGETS.join(' / ')

function isDoubaoSupportedTarget(target: string): target is DoubaoSupportedTarget {
  return SUPPORTED_TARGET_SET.has(target)
}

/** 校验宿主平台与 CPU 架构是否在豆包 CLI 官方支持矩阵内 */
export function evaluateDoubaoPlatformSupport(
  platform: string = process.platform,
  arch: string = process.arch
): DoubaoPlatformSupportVerdict {
  const actualTarget = `${platform}-${arch}`
  if (isDoubaoSupportedTarget(actualTarget)) {
    return { supported: true, target: actualTarget }
  }
  return {
    supported: false,
    actualTarget,
    reason: `Doubao CLI is not supported on ${actualTarget}. Supported targets: ${SUPPORTED_TARGETS_LABEL}.`
  }
}

/** 不支持架构时生成携带面向用户诊断信息的错误，支持时返回 null */
export function doubaoUnsupportedPlatformError(
  platform: string = process.platform,
  arch: string = process.arch
): Error | null {
  const verdict = evaluateDoubaoPlatformSupport(platform, arch)
  if (verdict.supported) {
    return null
  }
  return withProviderDiagnostic(
    new Error(verdict.reason),
    providerDiagnostic(verdict.reason, 'person')
  )
}

function readWindowsEnvCaseInsensitive(
  env: Readonly<Record<string, string | undefined>>,
  targetKey: string
): string | undefined {
  const upper = targetKey.toUpperCase()
  return Object.entries(env)
    .find(([key]) => key.toUpperCase() === upper)?.[1]
    ?.trim()
}

/** 解析 Windows 11 / macOS / Linux 下豆包 CLI 的额外安装目录（零硬编码路径字面量） */
export function resolveDoubaoInstallDirectories(input: {
  env: Readonly<Record<string, string | undefined>>
  homePath: string
  platform?: NodeJS.Platform
}): string[] {
  const platform = input.platform ?? process.platform
  const { env, homePath } = input
  if (platform === 'win32') {
    const appData = readWindowsEnvCaseInsensitive(env, 'APPDATA')
    const npmGlobalDir =
      appData && win32.isAbsolute(appData)
        ? join(appData, 'npm')
        : join(homePath, 'AppData', 'Roaming', 'npm')
    const normalizedEnv: Record<string, string> = {}
    for (const [key, value] of Object.entries(env)) {
      if (value !== undefined) {
        normalizedEnv[key] = value
      }
    }
    return [
      ...new Set([
        npmGlobalDir,
        join(homePath, 'AppData', 'Roaming', 'npm'),
        ...windowsLocalAppDataBinDirectories(normalizedEnv, homePath, 'doubao')
      ])
    ]
  }
  return [
    ...new Set([
      join(homePath, '.local', 'bin'),
      ...getVersionManagerBinPaths({ platform, homePath })
    ])
  ]
}
