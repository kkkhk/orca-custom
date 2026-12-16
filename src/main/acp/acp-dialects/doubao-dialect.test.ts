import { describe, expect, it } from 'vitest'
import { AcpAgentError } from '../transport/acp-errors'
import { DOUBAO_ACP_DIALECT } from './doubao-dialect'

describe('DOUBAO_ACP_DIALECT', () => {
  it('maps Build/Plan interaction modes to default and plan', () => {
    expect(DOUBAO_ACP_DIALECT.interactionModes).toEqual({
      default: 'default',
      plan: 'plan'
    })
    expect(DOUBAO_ACP_DIALECT.clientCapabilities).toEqual({ elicitation: { form: {} } })
  })

  it('classifies unauthenticated and expired token errors as authenticationRequired', () => {
    const authErrors = [
      new AcpAgentError(-32000, 'User is not logged in. Run doubao auth login.'),
      new AcpAgentError(-32603, 'Unauthorized: token expired'),
      new AcpAgentError(-32000, '账号未登录，请先登录')
    ]
    for (const error of authErrors) {
      expect(DOUBAO_ACP_DIALECT.authenticationRequired?.(error)).toBe(true)
    }
    expect(
      DOUBAO_ACP_DIALECT.authenticationRequired?.(new AcpAgentError(-32603, 'Context window full'))
    ).toBe(false)
  })
})
