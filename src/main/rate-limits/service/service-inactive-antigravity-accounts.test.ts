import { describe, expect, it, vi } from 'vitest'
import type { InactiveAntigravityReadStatus } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { publishedInactiveAntigravityReads } from './inactive-antigravity-read-status'
import { prepareHostAntigravityRunner } from '../providers/antigravity/antigravity-usage-host-program'
import { fetchInactiveAntigravityAccountUsage } from '../providers/antigravity/antigravity-inactive-account-usage'
import { canRunPass } from './service-inactive-antigravity'

vi.mock('../providers/antigravity/antigravity-usage-host-program', () => ({
  prepareHostAntigravityRunner: vi.fn()
}))
vi.mock('../providers/antigravity/antigravity-inactive-account-usage', () => ({
  fetchInactiveAntigravityAccountUsage: vi.fn()
}))

describe('service-inactive-antigravity-accounts（合规禁用）', () => {
  it('canRunPass 与 publishedInactiveAntigravityReads 全平台禁用非活跃账号后台读取', () => {
    const accounts = [
      { accountId: 'a', email: 'a@example.com', active: true, selected: true, rateLimits: null },
      { accountId: 'b', email: 'b@example.com', active: false, selected: false, rateLimits: null }
    ]
    const status = new Map<string, InactiveAntigravityReadStatus>([['b', 'reading']])
    const host = { runtime: 'host' as const, wslDistro: null }

    expect(publishedInactiveAntigravityReads(status, host, accounts, 'linux')).toEqual([
      { accountId: 'b', status: 'not-read' }
    ])
    expect(publishedInactiveAntigravityReads(status, host, accounts, 'win32')).toEqual([
      { accountId: 'b', status: 'not-read' }
    ])
    expect(publishedInactiveAntigravityReads(status, host, accounts, 'darwin')).toEqual([
      { accountId: 'b', status: 'not-read' }
    ])
    expect(
      canRunPass(
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub only checks constant false return.
        {} as Parameters<typeof canRunPass>[0],
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub only checks constant false return.
        {
          readInactiveCandidates: async () => [],
          recordInactiveReadings: async () => {}
        } as unknown as Parameters<typeof canRunPass>[1]
      )
    ).toBe(false)
    expect(prepareHostAntigravityRunner).not.toHaveBeenCalled()
    expect(fetchInactiveAntigravityAccountUsage).not.toHaveBeenCalled()
  })
})
