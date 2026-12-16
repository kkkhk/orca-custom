import { homedir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { stripAnsiEscapeSequences } from '../../shared/terminal/protocol/escape/ansi-escape-sequences'
import { resolveCliCommand } from '../../shared/shell/command-resolution/node-cli-command-resolution'
import { resolveHiddenProbeCwd } from '../lib/hidden-probe-cwd'
import {
  evaluateDoubaoPlatformSupport,
  resolveDoubaoInstallDirectories
} from './doubao-platform-gate'

export type DoubaoAuthProcessSpec = Parameters<typeof runProcess>[0]
export type DoubaoAuthProcessResult = Awaited<ReturnType<typeof runProcess>>

export const DOUBAO_AUTH_STATUS_TIMEOUT_MS = 5_000
export const DOUBAO_AUTH_STATUS_MAX_OUTPUT_BYTES = 32 * 1024

/** `doubao auth status --verify` 探测结果契约 */
export type DoubaoVerifiedAuthStatus =
  | { readonly status: 'authenticated'; readonly accountLabel?: string }
  | { readonly status: 'unauthenticated'; readonly detail: string }
  | {
      readonly status: 'probe-failed'
      readonly kind: 'cli-missing' | 'timeout' | 'unsupported-platform' | 'error'
      readonly detail: string
    }

export type DoubaoAuthCommandRunner = (
  spec: DoubaoAuthProcessSpec
) => Promise<DoubaoAuthProcessResult>

export type ProbeDoubaoAuthStatusOptions = {
  readonly command?: string
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly homePath?: string
  readonly platform?: NodeJS.Platform
  readonly arch?: string
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
  readonly cwd?: string
  readonly runCommand?: DoubaoAuthCommandRunner
  readonly resolveCommand?: (input: {
    command: string
    env: Readonly<Record<string, string | undefined>>
    homePath: string
    platform: NodeJS.Platform
    extraDirs: readonly string[]
  }) => string | null
}

const UNAUTHENTICATED_PATTERN =
  /\b(not\s+logged\s+in|not\s+authenticated|unauthenticated|login\s+required|token\s+expired|session\s+expired|invalid\s+token|unauthorized|please\s+login|run\s+`?doubao\s+auth\s+login`?)\b|未登录|尚未登录|登录已过期|凭证已过期|请先登录/i

const TRANSIENT_NETWORK_PATTERN =
  /\b(etimedout|econnreset|econnrefused|enotfound|eai_again|socket\s+hang\s+up|network\s+error|fetch\s+failed|timed?\s*out|temporary\s+failure)\b|网络错误|连接超时/i

const ACCOUNT_LABEL_PATTERN =
  /^\s*(?:account|user|logged\s+in\s+as|email|phone|账号|用户)\s*[:：]?\s*(.+?)\s*$/im

const AUTH_LOGIN_HINT = 'Run `doubao auth login` to sign in.'

function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  )
}

function defaultResolveCommand(input: {
  command: string
  env: Readonly<Record<string, string | undefined>>
  homePath: string
  platform: NodeJS.Platform
  extraDirs: readonly string[]
}): string | null {
  const pathKey = input.platform === 'win32' ? 'Path' : 'PATH'
  const existingPath =
    Object.entries(input.env).find(([key]) =>
      input.platform === 'win32' ? key.toUpperCase() === 'PATH' : key === pathKey
    )?.[1] ?? ''
  const delimiter = input.platform === 'win32' ? ';' : ':'
  const pathEnv = [...(existingPath ? [existingPath] : []), ...input.extraDirs].join(delimiter)
  return resolveCliCommand(input.command, {
    platform: input.platform,
    homePath: input.homePath,
    pathEnv
  })
}

function extractAccountLabel(output: string): string | undefined {
  const match = ACCOUNT_LABEL_PATTERN.exec(output)
  const label = match?.[1]?.trim()
  return label && label.length > 0 ? label : undefined
}

function buildUnauthenticatedDetail(cleanedOutput: string): string {
  const summary = cleanedOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  if (!summary) {
    return `Doubao CLI is not signed in. ${AUTH_LOGIN_HINT}`
  }
  return summary.toLowerCase().includes('doubao auth login')
    ? summary
    : `${summary} ${AUTH_LOGIN_HINT}`
}

/** 只读探测豆包 CLI 登录状态（`doubao auth status --verify`） */
export async function probeDoubaoAuthStatus(
  options: ProbeDoubaoAuthStatusOptions = {}
): Promise<DoubaoVerifiedAuthStatus> {
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const verdict = evaluateDoubaoPlatformSupport(platform, arch)
  if (!verdict.supported) {
    return {
      status: 'probe-failed',
      kind: 'unsupported-platform',
      detail: verdict.reason
    }
  }
  if (options.signal?.aborted) {
    return {
      status: 'probe-failed',
      kind: 'error',
      detail: 'Doubao auth status probe was aborted.'
    }
  }

  const homePath = options.homePath ?? homedir()
  const env = options.env ?? process.env
  const requestedCommand = options.command?.trim() || 'doubao'
  const extraDirs = resolveDoubaoInstallDirectories({ env, homePath, platform })
  const resolveCommand = options.resolveCommand ?? defaultResolveCommand
  const resolvedCommand =
    resolveCommand({
      command: requestedCommand,
      env,
      homePath,
      platform,
      extraDirs
    }) ??
    (platform === 'win32' && requestedCommand === 'doubao' && extraDirs[0]
      ? join(extraDirs[0], 'doubao.cmd')
      : requestedCommand)

  const runCommand: DoubaoAuthCommandRunner = options.runCommand ?? ((spec) => runProcess(spec))
  let result: DoubaoAuthProcessResult
  try {
    result = await runCommand({
      program: resolvedCommand,
      args: ['auth', 'status', '--verify'],
      cwd: options.cwd ?? resolveHiddenProbeCwd(),
      env: env as NodeJS.ProcessEnv,
      timeoutMs: options.timeoutMs ?? DOUBAO_AUTH_STATUS_TIMEOUT_MS,
      maxOutputBytes: DOUBAO_AUTH_STATUS_MAX_OUTPUT_BYTES,
      signal: options.signal
    })
  } catch (error) {
    if (options.signal?.aborted) {
      return {
        status: 'probe-failed',
        kind: 'error',
        detail: 'Doubao auth status probe was aborted.'
      }
    }
    if (isErrnoCode(error, 'ENOENT')) {
      return {
        status: 'probe-failed',
        kind: 'cli-missing',
        detail: `Doubao CLI executable not found (${resolvedCommand}).`
      }
    }
    return {
      status: 'probe-failed',
      kind: 'error',
      detail: error instanceof Error ? error.message : String(error)
    }
  }

  if (options.signal?.aborted) {
    return {
      status: 'probe-failed',
      kind: 'error',
      detail: 'Doubao auth status probe was aborted.'
    }
  }
  if (result.timedOut) {
    return {
      status: 'probe-failed',
      kind: 'timeout',
      detail: `Doubao auth status check timed out after ${options.timeoutMs ?? DOUBAO_AUTH_STATUS_TIMEOUT_MS}ms.`
    }
  }

  const cleaned = stripAnsiEscapeSequences(`${result.stdout}\n${result.stderr}`).trim()
  if (result.code === 0) {
    if (UNAUTHENTICATED_PATTERN.test(cleaned)) {
      return {
        status: 'unauthenticated',
        detail: buildUnauthenticatedDetail(cleaned)
      }
    }
    const accountLabel = extractAccountLabel(cleaned)
    return accountLabel ? { status: 'authenticated', accountLabel } : { status: 'authenticated' }
  }

  if (UNAUTHENTICATED_PATTERN.test(cleaned)) {
    return {
      status: 'unauthenticated',
      detail: buildUnauthenticatedDetail(cleaned)
    }
  }
  if (TRANSIENT_NETWORK_PATTERN.test(cleaned)) {
    return {
      status: 'probe-failed',
      kind: 'error',
      detail: cleaned || 'Transient network failure while verifying Doubao login.'
    }
  }
  if (result.code !== null && result.code !== 0) {
    return {
      status: 'unauthenticated',
      detail: buildUnauthenticatedDetail(cleaned)
    }
  }
  return {
    status: 'probe-failed',
    kind: 'error',
    detail: cleaned || 'Doubao auth status check terminated unexpectedly.'
  }
}
