import { lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchInactiveAntigravityAccountUsage,
  isEligibleInactiveAntigravityCredential,
  sweepStaleInactiveAntigravityHomes
} from './antigravity-inactive-account-usage'
import type { HostAntigravityRunner } from './antigravity-usage-host-program'

const makeCredential = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({
    auth_method: 'consumer',
    token: {
      access_token: 'access-old',
      refresh_token: 'refresh-1',
      expiry: '2026-01-01T00:00:00Z'
    },
    ...overrides
  })

let tempDir = ''
let realHome = ''
let usageRoot = ''

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'orca-agy-inactive-'))
  realHome = join(tempDir, 'real-home')
  usageRoot = join(tempDir, 'usage-root')
  await mkdir(join(realHome, '.gemini', 'antigravity-cli'), { recursive: true, mode: 0o700 })
})

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true })
})

function makeRunner(
  run: HostAntigravityRunner['run']
): HostAntigravityRunner & { verifiedVersion: string } {
  return {
    homePath: realHome,
    env: { PATH: '/usr/bin', HOME: realHome },
    platform: 'linux',
    run,
    verifyVersion: async () => ({ supported: true, version: '1.5.22' }),
    verifiedVersion: '1.5.22'
  }
}

describe('antigravity-inactive-account-usage（合规禁用非活跃账号后台刷新）', () => {
  it('在全平台均直接跳过非活跃账号查询，不启动 agy 子进程', async () => {
    const runSpy = vi.fn(async () => ({
      code: 0,
      signal: null,
      stdout: '',
      stderr: '',
      timedOut: false
    }))
    for (const platform of ['linux', 'darwin', 'win32'] as const) {
      const result = await fetchInactiveAntigravityAccountUsage(
        { id: `acct-${platform}`, credentials: makeCredential() },
        { ...makeRunner(runSpy), platform },
        { usageRootDir: usageRoot }
      )
      expect(result).toEqual({ kind: 'skipped' })
    }
    expect(runSpy).not.toHaveBeenCalled()
  })

  it('保留凭证资格校验与旧临时目录清理能力', async () => {
    const methods = ['gemini-api-key', 'agent-platform', 'consumer', 'oauth-personal']
    const eligible = methods.map((m) =>
      isEligibleInactiveAntigravityCredential(makeCredential({ auth_method: m }))
    )
    expect([...eligible, isEligibleInactiveAntigravityCredential('x')].join()).toBe(
      'false,false,true,true,false'
    )

    const orphan = join(usageRoot, 'orphan-crash-home')
    await mkdir(orphan, { recursive: true, mode: 0o700 })
    await writeFile(join(orphan, 'leftover'), 'x', { mode: 0o600 })
    await sweepStaleInactiveAntigravityHomes(usageRoot)
    await expect(lstat(orphan)).rejects.toThrow()
  })
})
