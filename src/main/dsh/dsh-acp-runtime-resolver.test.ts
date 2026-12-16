import { describe, expect, it } from 'vitest'
import { detectDshAcpMode, resolveDshAcpLaunchArgs } from './dsh-acp-runtime-resolver'

describe('dsh-acp-runtime-resolver', () => {
  it('默认严格向后兼容 --profile acp 轨道', () => {
    expect(detectDshAcpMode()).toBe('profile')
    expect(resolveDshAcpLaunchArgs()).toEqual({
      mode: 'profile',
      command: 'dsh',
      args: ['--profile', 'acp']
    })
  })

  it('支持通过 DSH_ACP_MODE=native 或宿主支持探测切换到原生 dsh acp 轨道', () => {
    expect(resolveDshAcpLaunchArgs({ env: { DSH_ACP_MODE: 'native' } })).toEqual({
      mode: 'native',
      command: 'dsh',
      args: ['acp']
    })
    expect(resolveDshAcpLaunchArgs({ supportsNativeAcp: true })).toEqual({
      mode: 'native',
      command: 'dsh',
      args: ['acp']
    })
    // 显式指定 profile 时优先保留兼容性覆盖。
    expect(
      resolveDshAcpLaunchArgs({ env: { DSH_ACP_MODE: 'profile' }, supportsNativeAcp: true })
    ).toEqual({
      mode: 'profile',
      command: 'dsh',
      args: ['--profile', 'acp']
    })
  })
})
