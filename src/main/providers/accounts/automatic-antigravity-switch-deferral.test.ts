import { describe, expect, it } from 'vitest'
import { HOST_TEST_NOW as NOW } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { agySwitchDeferral } from './automatic-antigravity-switch-deferral'
import type { AutomaticAccountSwitchCut } from './automatic-switch-adapter'

const entry = (id: string) => {
  const trigger: AutomaticAccountSwitchCut = {
    id,
    home: { variable: 'HOME', path: '/homes/agy' },
    cut: { chain: 0, turnItemId: id, turnEndedAt: NOW - 1 }
  }
  return { cutId: id, trigger }
}

describe('automatic-antigravity-switch-deferral', () => {
  it('保留纯延迟判定逻辑且不触发自动切换', () => {
    const deferral = agySwitchDeferral({}, () => true)
    const cut = entry('cut-1')
    expect(deferral.defer([cut], NOW, false)).toEqual({ reasons: [], deferred: [cut.trigger] })
    expect(deferral.split([cut], NOW + 9_999)).toEqual({ due: [], held: [cut], expired: [] })
    expect(deferral.split([cut], NOW + 10_000).due).toEqual([cut])
  })
})
