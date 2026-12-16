import { afterEach, describe, expect, it } from 'vitest'
import { setActiveMuseModePolicyForLaunch } from '../../muse/muse-billing-privacy-guard'
import { AcpAgentError } from '../transport/acp-errors'
import { createMuseAcpDialect } from './muse-dialect'

describe('createMuseAcpDialect', () => {
  afterEach(() => {
    setActiveMuseModePolicyForLaunch(null)
  })

  it('Windows 平台下显式降级隐藏 voice 与 session-message，POSIX 保持可用', () => {
    const posixDialect = createMuseAcpDialect('darwin')
    const winDialect = createMuseAcpDialect('win32')

    expect(posixDialect.withheldCommands).toEqual(['login', 'logout', 'contributor'])
    expect(winDialect.withheldCommands).toEqual([
      'login',
      'logout',
      'contributor',
      'voice',
      'session-message'
    ])
    expect(posixDialect.probesModelEfforts).toBe('on-demand')
  })

  it('识别未登录错误并在额度耗尽且未授权付费回退时返回明确拒绝详情', () => {
    const dialect = createMuseAcpDialect('linux')
    expect(
      dialect.authenticationRequired?.(
        new AcpAgentError(-32000, 'not logged in: run `muse login` first')
      )
    ).toBe(true)

    setActiveMuseModePolicyForLaunch({
      confirmedPrivacyMode: 'standard',
      allowPaidApiFallback: false
    })
    const failure = dialect.promptFailure?.(
      new AcpAgentError(-32000, 'Monthly subscription quota exceeded (quota_exceeded)'),
      123456
    )
    expect(failure?.failureDetail).toContain('pay-as-you-go API fallback is locked')
    expect(failure?.usageLimit?.window).toBe('credits')
  })
})
