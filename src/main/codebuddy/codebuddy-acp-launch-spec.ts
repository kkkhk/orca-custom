import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { CODEBUDDY_ACP_DIALECT } from '../acp/acp-dialects/codebuddy-dialect'
import type { AcpAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverCodeBuddyInstructions } from '../acp/launch/acp-instructions'
import { windowsLocalAppDataBinDirectories } from '../acp/launch/acp-windows-install-directories'
import { isLegacyAgentSessionAccountHome } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { resolveAbsoluteDirOverride } from '../../shared/file-access/absolute-dir-override'
import {
  resumeInvocationFromOptions,
  type StructuredAgentResumeInvocation,
  type StructuredAgentSessionHistory
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { parseClaudeResumeArgs } from '../claude/claude-cli-conversations'

const CODEBUDDY_CONFIG_DIR_ENV = 'CODEBUDDY_CONFIG_DIR'

export type CodeBuddyRegionVariant = {
  readonly agent: 'codebuddy' | 'codebuddy-cn'
  /** 区域域名标识：国际版 codebuddy.ai，国内版 codebuddy.cn */
  readonly regionDomain: 'codebuddy.ai' | 'codebuddy.cn'
  /** 默认主目录子文件夹名：'.codebuddy' vs '.codebuddy-cn' */
  readonly defaultFolderName: '.codebuddy' | '.codebuddy-cn'
  /** 是否始终显式注入 CODEBUDDY_CONFIG_DIR（国内版必须为 true 以免落入国际版默认 ~/.codebuddy） */
  readonly alwaysInjectConfigDir: boolean
}

export const CODEBUDDY_GLOBAL_VARIANT: CodeBuddyRegionVariant = {
  agent: 'codebuddy',
  regionDomain: 'codebuddy.ai',
  defaultFolderName: '.codebuddy',
  alwaysInjectConfigDir: false
}

export const CODEBUDDY_CN_VARIANT: CodeBuddyRegionVariant = {
  agent: 'codebuddy-cn',
  regionDomain: 'codebuddy.cn',
  defaultFolderName: '.codebuddy-cn',
  alwaysInjectConfigDir: true
}

// Same flag names as Claude Code, but a fork without a --resume ID reads the --session-id
// conversation and writes a random new one, and outside a fork --session-id wins over --resume.
function parseCodeBuddyResumeArgs(args: readonly string[]): StructuredAgentResumeInvocation | null {
  const folded = args.map((token) => token.toLowerCase())
  const sessionId = resumeInvocationFromOptions(folded, {
    targetless: [],
    markers: ['--session-id']
  })
  if (!folded.includes('--fork-session')) {
    return sessionId ?? parseClaudeResumeArgs(folded)
  }
  const resumeId = resumeInvocationFromOptions(folded, {
    targetless: [],
    markers: ['--resume', '-r']
  })
  return resumeId?.target ? sessionId : null
}

function createCodeBuddySessionHistory(
  agent: 'codebuddy' | 'codebuddy-cn'
): StructuredAgentSessionHistory {
  return {
    rowAgents: [agent],
    rowSessionId: (link) => link.handle.nativeId,
    parseResumeArgs: parseCodeBuddyResumeArgs
  }
}

function readEnvCaseInsensitive(
  env: Readonly<Record<string, string | undefined>>,
  targetKey: string,
  platform: NodeJS.Platform
): string | undefined {
  if (platform !== 'win32') {
    const desc = Object.getOwnPropertyDescriptor(env, targetKey)
    return typeof desc?.value === 'string' ? desc.value : undefined
  }
  const upper = targetKey.toUpperCase()
  for (const [key, value] of Object.entries(env)) {
    if (key.toUpperCase() === upper && value !== undefined) {
      return value
    }
  }
  return env[targetKey]
}

function findMatchingEnvKeys(
  env: Readonly<Record<string, string | undefined>>,
  targetKey: string,
  platform: NodeJS.Platform
): string[] {
  const upper = targetKey.toUpperCase()
  return Object.keys(env).filter((key) =>
    platform === 'win32' ? key.toUpperCase() === upper : key === targetKey
  )
}

function deleteCaseVariantKeys(
  env: Record<string, string>,
  targetKey: string,
  platform: NodeJS.Platform
): Record<string, string> {
  const next = { ...env }
  for (const key of findMatchingEnvKeys(next, targetKey, platform)) {
    delete next[key]
  }
  return next
}

function trailingFolderName(pathValue: string): string {
  const trimmed = pathValue.trim().replace(/[\\/]+$/u, '')
  if (!trimmed) {
    return ''
  }
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return (idx === -1 ? trimmed : trimmed.slice(idx + 1)).toLowerCase()
}

function isOppositeRegionDefaultFolder(
  candidatePath: string | undefined,
  variant: CodeBuddyRegionVariant
): boolean {
  if (!candidatePath) {
    return false
  }
  const folder = trailingFolderName(candidatePath)
  return variant.agent === 'codebuddy' ? folder === '.codebuddy-cn' : folder === '.codebuddy'
}

function resolveRegionHomePath(
  variant: CodeBuddyRegionVariant,
  launchEnv: NodeJS.ProcessEnv,
  homePath: string,
  platform: NodeJS.Platform
): string {
  const pathApi = platform === 'win32' ? win32 : posix
  const fallback = pathApi.join(homePath, variant.defaultFolderName)
  const fromLaunch = readEnvCaseInsensitive(launchEnv, CODEBUDDY_CONFIG_DIR_ENV, platform)
  const fromProcess = readEnvCaseInsensitive(process.env, CODEBUDDY_CONFIG_DIR_ENV, platform)
  const raw = fromLaunch ?? fromProcess
  if (isOppositeRegionDefaultFolder(raw, variant)) {
    return fallback
  }
  return resolveAbsoluteDirOverride(raw, fallback)
}

export function createCodeBuddyAccountBinding(
  variant: CodeBuddyRegionVariant,
  runtime: { homePath?: () => string; platform?: NodeJS.Platform } = {}
): AcpAccountBinding {
  const getHomePath = runtime.homePath ?? homedir
  const getPlatform = (): NodeJS.Platform => runtime.platform ?? process.platform

  return {
    pin: { accountHomeVariable: CODEBUDDY_CONFIG_DIR_ENV },
    resolve: async ({ launchEnv }) => ({
      variable: CODEBUDDY_CONFIG_DIR_ENV,
      path: resolveRegionHomePath(variant, launchEnv, getHomePath(), getPlatform())
    }),
    environment: (home, env) => {
      if (!isLegacyAgentSessionAccountHome(home) || home.variable !== CODEBUDDY_CONFIG_DIR_ENV) {
        throw new Error(`sessions of this agent pin ${CODEBUDDY_CONFIG_DIR_ENV}`)
      }
      const platform = getPlatform()
      const cleaned = deleteCaseVariantKeys(env, CODEBUDDY_CONFIG_DIR_ENV, platform)
      if (variant.alwaysInjectConfigDir) {
        return { ...cleaned, [CODEBUDDY_CONFIG_DIR_ENV]: home.path }
      }
      const pathApi = platform === 'win32' ? win32 : posix
      const defaultFolder = pathApi.join(getHomePath(), variant.defaultFolderName)
      const explicitBefore = readEnvCaseInsensitive(env, CODEBUDDY_CONFIG_DIR_ENV, platform)
      // 仅当国际版使用默认 .codebuddy 且用户未在 env 中显式覆写为其他目录时，保持变量未设置以兼容 ~/.codebuddy.json
      if (
        (explicitBefore === undefined || isOppositeRegionDefaultFolder(explicitBefore, variant)) &&
        home.path === defaultFolder
      ) {
        return cleaned
      }
      return { ...cleaned, [CODEBUDDY_CONFIG_DIR_ENV]: home.path }
    },
    prepare: variant.alwaysInjectConfigDir
      ? async (env) => {
          const dir = readEnvCaseInsensitive(env, CODEBUDDY_CONFIG_DIR_ENV, getPlatform())
          if (dir) {
            await mkdir(dir, { recursive: true, mode: 0o700 })
          }
        }
      : undefined
  }
}

export function resolveCodeBuddyInstallDirectories(input: {
  env: Readonly<Record<string, string>>
  homePath: string
  platform?: NodeJS.Platform
}): string[] {
  const platform = input.platform ?? process.platform
  const { env, homePath } = input
  if (platform === 'win32') {
    const appData = readEnvCaseInsensitive(env, 'APPDATA', platform)?.trim()
    const localAppData = readEnvCaseInsensitive(env, 'LOCALAPPDATA', platform)?.trim()
    const npmGlobalDir =
      appData && win32.isAbsolute(appData)
        ? win32.join(appData, 'npm')
        : win32.join(homePath, 'AppData', 'Roaming', 'npm')
    const localBinDirs =
      process.platform === 'win32'
        ? windowsLocalAppDataBinDirectories(env, homePath, 'codebuddy')
        : [
            ...(localAppData && win32.isAbsolute(localAppData)
              ? [win32.join(localAppData, 'codebuddy', 'bin')]
              : []),
            win32.join(homePath, 'AppData', 'Local', 'codebuddy', 'bin')
          ]
    return [
      ...new Set([npmGlobalDir, win32.join(homePath, 'AppData', 'Roaming', 'npm'), ...localBinDirs])
    ]
  }
  return [join(homePath, '.local', 'bin')]
}

export function createCodeBuddyLaunchSpec(variant: CodeBuddyRegionVariant): AcpLaunchSpec {
  const account = createCodeBuddyAccountBinding(variant)
  return {
    agent: variant.agent,
    command: 'codebuddy',
    args: () => ['--acp'],
    env: {},
    scrubEnvironment: (env, inherited) => {
      const platform = process.platform
      if (!variant.alwaysInjectConfigDir && !(CODEBUDDY_CONFIG_DIR_ENV in env)) {
        // 国际版走默认目录时，若宿主继承了指向国内版或大小写变体的 CODEBUDDY_CONFIG_DIR，需显式剥离
        return findMatchingEnvKeys(inherited, CODEBUDDY_CONFIG_DIR_ENV, platform).filter((key) =>
          isOppositeRegionDefaultFolder(inherited[key], variant)
        )
      }
      // 国内版或显式设定时，清理非规范大小写残留键
      return findMatchingEnvKeys(inherited, CODEBUDDY_CONFIG_DIR_ENV, platform).filter(
        (key) => key !== CODEBUDDY_CONFIG_DIR_ENV
      )
    },
    dialect: CODEBUDDY_ACP_DIALECT,
    loginCommand: agentSessionSetupFor(variant.agent)?.loginCommand ?? [],
    account,
    installDirectories: ({ env, homePath }) =>
      resolveCodeBuddyInstallDirectories({ env, homePath }),
    // 2.121.0 added the Full Access mode Orca's full access selects.
    minimumVersions: ['2.121.0'],
    // Its Bypass Permissions mode still asks before risky commands; Full Access asks nothing.
    permissionModeConfig: {
      values: {
        ask: 'default',
        'accept-edits': 'acceptEdits',
        auto: 'auto',
        'full-access': 'fullAccess'
      }
    },
    // Only a session lists models, and CodeBuddy cannot delete a listing session.
    modelDiscovery: {
      kind: 'unavailable',
      reason: 'CodeBuddy lists its models only inside a session it cannot delete'
    },
    instructions: deliverCodeBuddyInstructions,
    instructionsInWorkspace: true,
    compaction: true,
    compactionInstructions: true,
    transcriptImport: null,
    sessionHistory: createCodeBuddySessionHistory(variant.agent),
    // No session/delete: a naming task's session would land in the user's CodeBuddy history.
    keepsEverySession: true
  }
}

export const CODEBUDDY_LAUNCH_SPEC: AcpLaunchSpec =
  createCodeBuddyLaunchSpec(CODEBUDDY_GLOBAL_VARIANT)
export const CODEBUDDY_CN_LAUNCH_SPEC: AcpLaunchSpec =
  createCodeBuddyLaunchSpec(CODEBUDDY_CN_VARIANT)
