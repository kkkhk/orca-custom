import { expect, it, vi } from 'vitest'
import {
  ACP_PROTOCOL_VERSION,
  NewSessionRequestSchema,
  type InitializeResponse,
  type McpCapabilities,
  type McpServer
} from '../generated/acp-protocol.generated'
import { AcpAgentError } from '../transport/acp-errors'
import { ANTIGRAVITY_ACCOUNT_TYPE_UNSUPPORTED } from '../../../shared/agent-accounts/antigravity/antigravity-launch-messages'
import { ANTIGRAVITY_LAUNCH_SPEC } from '../../antigravity/antigravity-acp-launch-spec'
import { HERMES_LAUNCH_SPEC } from '../../hermes/hermes-acp-launch-spec'
import { DROID_LAUNCH_SPEC } from '../../droid/droid-acp-launch-spec'
import type { AcpMcpTransportPolicy } from '../launch/acp-launch-contract'
import { providerStartupFailureFact } from '../../native-chat/agent-session-wire/startup/structured-agent-session-failure-text'
import { acpSessionAuthOptions, setupAcpSession } from './acp-session-setup'

const INITIALIZED: InitializeResponse = {
  protocolVersion: ACP_PROTOCOL_VERSION,
  agentCapabilities: {
    loadSession: true,
    sessionCapabilities: { resume: {} }
  },
  authMethods: [
    { id: 'oauth-personal', name: 'Google' },
    { id: 'gemini-api-key', name: 'Gemini API key' }
  ]
}

it('authenticates before resuming a session when authenticateBeforeSession is set', async () => {
  const calls: { method: string; params: unknown }[] = []
  const started = await setupAcpSession(
    INITIALIZED,
    {
      cwd: '/workspace',
      mcpServers: [],
      sessionId: 'conv-1',
      resumePreference: 'resume',
      authMethodId: 'gemini-api-key',
      authenticateBeforeSession: true
    },
    async (method, params, schema) => {
      calls.push({ method, params })
      if (method === 'authenticate') {
        return schema.parse({})
      }
      return schema.parse({})
    }
  )
  expect(started.kind).toBe('resume')
  expect(calls.map((call) => call.method)).toEqual(['authenticate', 'session/resume'])
  expect(calls[0]!.params).toEqual({ methodId: 'gemini-api-key' })
})

it('refuses before opening a session when the required auth method is not advertised', async () => {
  const calls: string[] = []
  await expect(
    setupAcpSession(
      { ...INITIALIZED, authMethods: [{ id: 'oauth-personal', name: 'Google' }] },
      {
        cwd: '/workspace',
        mcpServers: [],
        sessionId: 'conv-1',
        authMethodId: 'gemini-api-key',
        authenticateBeforeSession: true,
        authMethodUnavailableMessage: 'Update Antigravity.'
      },
      async (method, _params, schema) => {
        calls.push(method)
        return schema.parse({})
      }
    )
  ).rejects.toThrow('Update Antigravity.')
  expect(calls).toEqual([])
})

it('says an unadvertised Antigravity account type word for word', async () => {
  const error = await setupAcpSession(
    INITIALIZED,
    {
      cwd: '/workspace',
      mcpServers: [],
      ...acpSessionAuthOptions(
        ANTIGRAVITY_LAUNCH_SPEC,
        INITIALIZED,
        {},
        { method: 'agent-platform' }
      )
    },
    async (_method, _params, schema) => schema.parse({})
  ).catch((failure: unknown) => failure)
  // Clients translate these Details by exact match.
  expect(providerStartupFailureFact(error).detail).toEqual({
    text: ANTIGRAVITY_ACCOUNT_TYPE_UNSUPPORTED,
    audience: 'person'
  })
})

it('never falls back to session/load when session/resume fails even if loadSession is advertised', async () => {
  const calls: string[] = []
  const resumeError = new AcpAgentError(
    -32603,
    'Failed to read session conv-1; retry, or load it with session/load'
  )
  await expect(
    setupAcpSession(
      INITIALIZED,
      { cwd: '/workspace', mcpServers: [], sessionId: 'conv-1', resumePreference: 'resume' },
      async (method) => {
        calls.push(method)
        throw resumeError
      }
    )
  ).rejects.toBe(resumeError)
  expect(calls).toEqual(['session/resume'])
})

it('opens, loads, and resumes a session with MCP transports filtered by capabilities and policy', async () => {
  const orca: McpServer = {
    type: 'http',
    name: 'orca',
    url: 'http://127.0.0.1:9477/api/v1/agent/mcp?token=secret-query-token',
    headers: [{ name: 'Authorization', value: 'Bearer secret-bearer-token' }]
  }
  const figma: McpServer = { name: 'figma', command: '/opt/figma-mcp', args: [], env: [] }
  const events: McpServer = {
    type: 'sse',
    name: 'events',
    url: 'http://127.0.0.1:9/sse?apiKey=secret-sse-key',
    headers: [{ name: 'X-Api-Key', value: 'secret-header-value' }]
  }
  const open = async (
    mcpCapabilities: McpCapabilities | undefined,
    opts: {
      sessionId?: string
      resumePreference?: 'load' | 'resume'
      mcpTransportPolicy?: AcpMcpTransportPolicy
    } = {}
  ): Promise<{ method: string; sent: string[]; hasPolicyField: boolean }> => {
    let methodSent = ''
    let sent: string[] = []
    let hasPolicyField = false
    await setupAcpSession(
      { ...INITIALIZED, agentCapabilities: { ...INITIALIZED.agentCapabilities, mcpCapabilities } },
      {
        cwd: '/workspace',
        mcpServers: [orca, figma, events],
        ...opts
      },
      async (method, params, schema) => {
        methodSent = method
        hasPolicyField =
          typeof params === 'object' && params !== null && 'mcpTransportPolicy' in params
        const { mcpServers } = NewSessionRequestSchema.parse(params)
        sent = mcpServers.map((server) => server.name)
        return schema.parse({ sessionId: 'sess-1' })
      }
    )
    return { method: methodSent, sent, hasPolicyField }
  }

  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    // 1. mcpCapabilities 缺省且无 policy：严格遵循 ACP 默认仅 stdio
    expect(await open(undefined)).toEqual({
      method: 'session/new',
      sent: ['figma'],
      hasPolicyField: false
    })
    // 2. mcpCapabilities 缺省 + Hermes/Droid 历史兼容 unadvertisedTransports: ['http']
    expect(
      await open(undefined, { mcpTransportPolicy: HERMES_LAUNCH_SPEC.mcpTransportPolicy })
    ).toEqual({
      method: 'session/new',
      sent: ['orca', 'figma'],
      hasPolicyField: false
    })
    expect(
      await open(undefined, { mcpTransportPolicy: DROID_LAUNCH_SPEC.mcpTransportPolicy })
    ).toEqual({
      method: 'session/new',
      sent: ['orca', 'figma'],
      hasPolicyField: false
    })
    // 3. Agent 显式声明 http: false 时优先于 unadvertisedTransports
    expect(
      await open({ http: false }, { mcpTransportPolicy: { unadvertisedTransports: ['http'] } })
    ).toEqual({
      method: 'session/new',
      sent: ['figma'],
      hasPolicyField: false
    })
    // 4. 客户端硬开关 allowedTransports 优先于 Agent 声明的 http/sse
    expect(
      await open(
        { http: true, sse: true },
        { mcpTransportPolicy: { allowedTransports: ['stdio'] } }
      )
    ).toEqual({
      method: 'session/new',
      sent: ['figma'],
      hasPolicyField: false
    })
    // 5. session/load 与 session/resume 与 session/new 过滤一致
    expect(await open(undefined, { sessionId: 'conv-1', resumePreference: 'load' })).toEqual({
      method: 'session/load',
      sent: ['figma'],
      hasPolicyField: false
    })
    expect(await open(undefined, { sessionId: 'conv-1', resumePreference: 'resume' })).toEqual({
      method: 'session/resume',
      sent: ['figma'],
      hasPolicyField: false
    })
    expect(await open({}, { sessionId: 'conv-1', resumePreference: 'load' })).toEqual({
      method: 'session/load',
      sent: ['figma'],
      hasPolicyField: false
    })
    expect(await open({ http: true })).toEqual({
      method: 'session/new',
      sent: ['orca', 'figma'],
      hasPolicyField: false
    })

    // 告警日志单行脱敏，不得泄露任何 token 或 header
    const logged = warnSpy.mock.calls.flat().join('\n')
    expect(logged).not.toContain('secret-query-token')
    expect(logged).not.toContain('secret-bearer-token')
    expect(logged).not.toContain('secret-sse-key')
    expect(logged).not.toContain('secret-header-value')
  } finally {
    warnSpy.mockRestore()
  }
})

it('forwards additionalDirectories on new, load, and resume only when advertised', async () => {
  const send = async (
    advertised: boolean,
    opts: { sessionId?: string; resumePreference?: 'load' | 'resume' } = {}
  ): Promise<{ method: string; additionalDirectories: unknown }> => {
    let sent: { method: string; additionalDirectories: unknown } = {
      method: '',
      additionalDirectories: undefined
    }
    await setupAcpSession(
      {
        ...INITIALIZED,
        agentCapabilities: {
          ...INITIALIZED.agentCapabilities,
          sessionCapabilities: {
            ...INITIALIZED.agentCapabilities?.sessionCapabilities,
            ...(advertised ? { additionalDirectories: {} } : {})
          }
        }
      },
      {
        cwd: '/workspace',
        additionalDirectories: ['/orca/chat-scratch/abc'],
        mcpServers: [],
        ...opts
      },
      async (method, params, schema) => {
        sent = {
          method,
          additionalDirectories:
            typeof params === 'object' && params !== null && 'additionalDirectories' in params
              ? params.additionalDirectories
              : undefined
        }
        return schema.parse({ sessionId: 'sess-1' })
      }
    )
    return sent
  }

  expect(await send(false)).toEqual({ method: 'session/new', additionalDirectories: undefined })
  expect(await send(false, { sessionId: 'conv-1', resumePreference: 'resume' })).toEqual({
    method: 'session/resume',
    additionalDirectories: undefined
  })
  expect(await send(true)).toEqual({
    method: 'session/new',
    additionalDirectories: ['/orca/chat-scratch/abc']
  })
  expect(await send(true, { sessionId: 'conv-1', resumePreference: 'load' })).toEqual({
    method: 'session/load',
    additionalDirectories: ['/orca/chat-scratch/abc']
  })
  expect(await send(true, { sessionId: 'conv-1', resumePreference: 'resume' })).toEqual({
    method: 'session/resume',
    additionalDirectories: ['/orca/chat-scratch/abc']
  })
})
