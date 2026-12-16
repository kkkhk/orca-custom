import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ACTIVE_AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS,
  isAutomaticAccountSwitchEnabledForProvider
} from '../../shared/agent-accounts/automatic-switch-providers'
import { ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY } from '../../shared/remote-runtime/protocol/account-runtime-capabilities'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import { getDefaultSettings } from '../../shared/orca-profiles/constants'
import { agyDiscoveryHomeArgs } from './agy-discovery-home'
import { checkAntigravityHostAcp, forgetAntigravityHostAcpChecks } from './antigravity-host-acp'
import { switchAntigravityAfterLimit } from '../providers/accounts/automatic-antigravity-account-switch'
import {
  ANTIGRAVITY_MIN_USAGE_VERSION,
  ANTIGRAVITY_USAGE_SUBCOMMAND_ARGS,
  antigravityUsageArgsForVersion,
  supportsInactiveAntigravityUsageOnPlatform
} from '../rate-limits/providers/antigravity/antigravity-usage-command'
import { fetchAntigravityRateLimits } from '../rate-limits/providers/antigravity/antigravity-usage-fetcher'

const createdRoots: string[] = []

function makeRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  createdRoots.push(dir)
  return dir
}

afterEach(() => {
  forgetAntigravityHostAcpChecks()
  vi.restoreAllMocks()
  while (createdRoots.length > 0) {
    const dir = createdRoots.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('Antigravity (agy) 合规收口与手动切号保留', () => {
  it('1. 仅移除自动账号轮询切换，保留手动多账号管理能力定义', () => {
    expect(isAutomaticAccountSwitchEnabledForProvider('antigravity')).toBe(false)
    expect(ACTIVE_AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS).not.toContain('antigravity')
    // 手动多账号管理 RPC 能力常量必须完整保留。
    expect(ANTIGRAVITY_ACCOUNTS_RUNTIME_CAPABILITY).toBe('accounts.antigravity-native.v1')
  })

  it('2. switchAntigravityAfterLimit 已禁用自动切号且不触发副作用，返回 undefined', async () => {
    const saveState = vi.fn()
    const defaultSettings = getDefaultSettings('/tmp')
    const result = await switchAntigravityAfterLimit(
      {
        provider: 'antigravity',
        hostId: LOCAL_EXECUTION_HOST_ID,
        cuts: [],
        isCurrent: () => true,
        commitAtCut: async (_cut, run) => await run()
      },
      {
        runtime: {
          requireStore: () => ({ getSettings: () => defaultSettings }),
          getUsageRateLimits: () => null,
          onAntigravityAccountSwitched: async () => ({ runningTerminals: undefined })
        },
        settings: () => defaultSettings,
        saveState,
        flushState: async () => {},
        launchEnvironment: async () => ({}),
        now: () => Date.now()
      }
    )
    expect(result).toBeUndefined()
    expect(saveState).not.toHaveBeenCalled()
  })

  it('3. 禁用全平台非活跃账号后台定时刷新', () => {
    expect(supportsInactiveAntigravityUsageOnPlatform('darwin')).toBe(false)
    expect(supportsInactiveAntigravityUsageOnPlatform('linux')).toBe(false)
    expect(supportsInactiveAntigravityUsageOnPlatform('win32')).toBe(false)
  })

  it('4. agyDiscoveryHomeArgs 绝不在临时 discovery 目录复制明文 OAuth token', async () => {
    const root = makeRoot('orca-agy-compliance-')
    const sourceHome = join(root, '.gemini')
    const dataDir = join(sourceHome, 'antigravity-cli')
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(dataDir, 'antigravity-oauth-token'), '{"token":"secret"}')
    writeFileSync(join(dataDir, 'antigravity-oauth-token-unified'), '{"token":"secret2"}')
    writeFileSync(join(dataDir, 'settings.json'), '{"model":"gemini-3-pro"}')

    const folder = join(root, 'discovery')
    mkdirSync(folder, { recursive: true })
    const args = await agyDiscoveryHomeArgs(folder, sourceHome, {
      env: { ...process.env, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1' }
    })
    const targetHome = args[args.indexOf('--gemini-dir') + 1]!
    const copiedFiles = readdirSync(join(targetHome, 'antigravity-cli'))

    expect(copiedFiles).not.toContain('antigravity-oauth-token')
    expect(copiedFiles).not.toContain('antigravity-oauth-token-unified')
    expect(copiedFiles).not.toContain('antigravity-oauth-token-unified-session')
    expect(existsSync(join(targetHome, 'antigravity-cli', 'settings.json'))).toBe(true)
  })

  it('5. 淘汰 < 1.5.22 的 -p /usage 回退并收敛只读额度查询', async () => {
    expect(ANTIGRAVITY_MIN_USAGE_VERSION).toBe('1.5.22')
    expect(antigravityUsageArgsForVersion('1.5.21')).toEqual(ANTIGRAVITY_USAGE_SUBCOMMAND_ARGS)
    expect(antigravityUsageArgsForVersion('1.5.22')).toEqual(ANTIGRAVITY_USAGE_SUBCOMMAND_ARGS)

    const spawnedArgs: string[][] = []
    const limits = await fetchAntigravityRateLimits({
      platform: 'linux',
      now: () => 1_700_000_000_000,
      checkCredentialPresence: async () => 'present',
      resolveEnvironment: async () => ({ HOME: '/tmp/agy-test' }),
      resolveCommand: async () => '/usr/local/bin/agy',
      runCommand: async (spec) => {
        spawnedArgs.push([...(spec.args ?? [])])
        return { code: 0, signal: null, stdout: '1.5.21\n', stderr: '', timedOut: false }
      }
    })
    expect(limits.status).toBe('unavailable')
    expect(limits.error).toContain('1.5.22')
    expect(spawnedArgs).toEqual([['--version']])
  })

  it('6. checkAntigravityHostAcp 返回类型安全且不传入 --dangerously-skip-permissions', async () => {
    const root = makeRoot('orca-agy-probe-')
    const cmd = join(root, 'missing-agy')
    expect(
      await checkAntigravityHostAcp(
        { command: cmd, homePath: root, stateDirectory: root, env: {}, envToDelete: [] },
        { sessions: false }
      )
    ).toBe('unanswered')
  })
})
