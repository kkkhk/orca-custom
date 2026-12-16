import { describe, expect, it, vi } from 'vitest'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import { switchAntigravityAfterLimit } from './automatic-antigravity-account-switch'

describe('automatic-antigravity-account-switch（合规禁用自动轮询）', () => {
  it('调用 switchAntigravityAfterLimit 始终返回 undefined 且不写入设置或触发切换回调', async () => {
    const saveState = vi.fn()
    const onSwitched = vi.fn()
    const settings = getDefaultSettings('/tmp')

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
          requireStore: () => ({ getSettings: () => settings }),
          getUsageRateLimits: () => null,
          onAntigravityAccountSwitched: async (change) => {
            onSwitched(change)
            return { runningTerminals: undefined }
          }
        },
        settings: () => settings,
        saveState,
        flushState: async () => {},
        launchEnvironment: async () => ({}),
        now: () => 1_800_000_000_000
      }
    )

    expect(result).toBeUndefined()
    expect(saveState).not.toHaveBeenCalled()
    expect(onSwitched).not.toHaveBeenCalled()
  })
})
