import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  InitializeRequestSchema,
  NewSessionRequestSchema,
  type McpServer,
  type SessionConfigOption
} from '../acp/generated/acp-protocol.generated'
import { acpClientInfo } from '../acp/launch/acp-client-info'
import { acpLaunchSpecFor } from '../acp/launch/acp-launch-registry'
import { applyAcpMessageOptions } from '../acp/turns/acp-message-execution-options'
import { isAcpReadySession } from '../acp/session/children/acp-structured-child'
import {
  acquireScriptedAcpRun,
  removeScriptedAcpRunFolders
} from '../acp/session/testing/acp-scripted-run.test-fixture'
import { tick } from '../acp/process/testing/acp-scripted-agent.test-support'
import {
  agentChatPermissionModes,
  isNativeChatAgent
} from '../../shared/agent-launch/permissions/agent-chat-permission-support'
import {
  AUTO_TUI_AGENT_ARGS,
  YOLO_TUI_AGENT_ARGS
} from '../../shared/agent-launch/permissions/tui-agent-permissions'
import { BOT_AGENTS } from '../../shared/bots/bot-agents'
import { getAgentSessionOptionLaunchCatalog } from '../../shared/agent-session/options/agent-session-option-catalog'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import {
  DOUBAO_LAUNCH_SPEC,
  DOUBAO_PERMISSION_MODE_VALUES,
  normalizeDoubaoUserLaunchArgs,
  scrubDoubaoProxyEnv
} from './doubao-acp-launch-spec'

afterEach(removeScriptedAcpRunFolders)

// 对齐实机 doubao 2.40.2 返回的真实 _permissions 配置项（无 category 字段）
const DOUBAO_PERMISSIONS_CONFIG_OPTION: SessionConfigOption = {
  id: '_permissions',
  name: 'Permissions',
  type: 'select',
  currentValue: 'ask_always',
  options: [
    { value: 'ask_always', name: 'Always ask' },
    { value: 'ask_risky', name: 'Ask when risky' },
    { value: 'always_allow', name: 'Allow all' }
  ]
}

const DOUBAO_MODE_CONFIG_OPTION: SessionConfigOption = {
  id: 'mode',
  name: 'Mode',
  type: 'select',
  category: 'mode',
  currentValue: 'default',
  options: [
    { value: 'default', name: 'Default' },
    { value: 'plan', name: 'Plan' }
  ]
}

describe('DOUBAO_LAUNCH_SPEC', () => {
  it('registers doubao across ACP registry, Native Chat, Bots, TUI permissions, and Worker catalog', () => {
    expect(acpLaunchSpecFor('doubao')).toBe(DOUBAO_LAUNCH_SPEC)
    expect(isNativeChatAgent('doubao')).toBe(true)
    expect(BOT_AGENTS).toContain('doubao')
    expect(agentChatPermissionModes('doubao')?.modes).toEqual(['ask', 'auto', 'full-access'])
    expect(YOLO_TUI_AGENT_ARGS.doubao).toBe('-y')
    expect(AUTO_TUI_AGENT_ARGS.doubao).toBe('--permission-mode auto')
    expect(agentSessionSetupFor('doubao')?.loginCommand).toEqual(['doubao', 'auth', 'login'])
    expect(getAgentSessionOptionLaunchCatalog('doubao')?.supportsWorkerLaunchPreferences).toBe(true)
  })

  it('builds acp serve args with -y only under fullAccess and deduplicates userLaunchArgs', () => {
    expect(DOUBAO_LAUNCH_SPEC.args({ fullAccess: false, pluginDirs: [] })).toEqual(['acp', 'serve'])
    expect(DOUBAO_LAUNCH_SPEC.args({ fullAccess: true, pluginDirs: [] })).toEqual([
      'acp',
      'serve',
      '-y'
    ])
    expect(
      normalizeDoubaoUserLaunchArgs([
        '--acp',
        'acp',
        'serve',
        '-y',
        '--append-system-prompt-file',
        '/tmp/prompt.md',
        '--append-system-prompt-file=/tmp/other.md',
        '--plugin-dir',
        '/tmp/plugin-a',
        '--plugin-dir=/tmp/plugin-b',
        '--model',
        'doubao-seed',
        '--verbose'
      ])
    ).toEqual(['--model', 'doubao-seed', '--verbose'])
    expect(DOUBAO_LAUNCH_SPEC.userLaunchArgs?.(['--acp', '-y', '--model', 'serve'], {})).toEqual([
      '--model',
      'serve'
    ])
  })

  it('scrubs inherited proxy env vars without setting NO_PROXY and keeps workspace instructions', () => {
    expect(
      scrubDoubaoProxyEnv(
        {},
        {
          HTTP_PROXY: 'http://127.0.0.1:7890',
          https_proxy: 'http://127.0.0.1:7890',
          ALL_PROXY: 'socks5://127.0.0.1:7890',
          PATH: '/usr/bin'
        }
      ).sort()
    ).toEqual(['ALL_PROXY', 'HTTP_PROXY', 'https_proxy'])
    expect(
      scrubDoubaoProxyEnv(
        { HTTPS_PROXY: 'http://custom:8080' },
        { HTTPS_PROXY: 'http://127.0.0.1:7890', HTTP_PROXY: 'http://127.0.0.1:7890' }
      )
    ).toEqual(['HTTP_PROXY'])
    expect(DOUBAO_LAUNCH_SPEC.instructionsInWorkspace).toBe(true)
    expect(DOUBAO_LAUNCH_SPEC.env).toEqual({ DOUBAO_CLI_NO_UPDATE_CHECK: '1' })
  })

  it('guarantees non-empty clientInfo name=orca and stdio-only MCP transport policy', () => {
    const info = acpClientInfo(DOUBAO_LAUNCH_SPEC)
    expect(info.name).toBe('orca')
    expect(info.name.trim().length).toBeGreaterThan(0)
    expect(info.version.trim().length).toBeGreaterThan(0)
    expect(DOUBAO_LAUNCH_SPEC.mcpTransportPolicy).toEqual({ allowedTransports: ['stdio'] })
    expect(DOUBAO_LAUNCH_SPEC.permissionModeConfig).toEqual({
      values: DOUBAO_PERMISSION_MODE_VALUES,
      fullAccessAtLaunch: true
    })
  })

  it('isolates configuration directory via DOUBAO_CONFIG_DIR', async () => {
    const defaultResolved = await DOUBAO_LAUNCH_SPEC.account.resolve({
      launchEnv: {},
      stateDirectory: join('tmp', 'orca-state')
    })
    expect(defaultResolved).toEqual({
      variable: 'DOUBAO_CONFIG_DIR',
      path: join(homedir(), '.doubao')
    })
    expect(DOUBAO_LAUNCH_SPEC.account.environment(defaultResolved, {})).toEqual({
      DOUBAO_CONFIG_DIR: join(homedir(), '.doubao')
    })

    const customDir = join(homedir(), '.doubao-work')
    const customResolved = await DOUBAO_LAUNCH_SPEC.account.resolve({
      launchEnv: { DOUBAO_CONFIG_DIR: customDir },
      stateDirectory: join('tmp', 'orca-state')
    })
    expect(customResolved).toEqual({
      variable: 'DOUBAO_CONFIG_DIR',
      path: customDir
    })
    expect(DOUBAO_LAUNCH_SPEC.account.environment(customResolved, {})).toEqual({
      DOUBAO_CONFIG_DIR: customDir
    })
  })

  it('completes initialize -> session/new (HTTP MCP filtered) -> 4-mode config switches -> session/prompt', async () => {
    const httpMcp: McpServer = {
      type: 'http',
      name: 'orca',
      url: 'http://127.0.0.1:9477/api/v1/agent/mcp',
      headers: []
    }
    const sseMcp: McpServer = {
      type: 'sse',
      name: 'events',
      url: 'http://127.0.0.1:9477/sse',
      headers: []
    }
    const stdioMcp: McpServer = {
      name: 'figma',
      command: '/opt/figma-mcp',
      args: [],
      env: []
    }

    const { session, agent, configured, settled } = await acquireScriptedAcpRun({
      toolFree: false,
      spec: DOUBAO_LAUNCH_SPEC,
      permissionMode: 'auto',
      mcpServers: [httpMcp, stdioMcp, sseMcp],
      configOptions: [DOUBAO_PERMISSIONS_CONFIG_OPTION, DOUBAO_MODE_CONFIG_OPTION]
    })

    // 1. initialize 携带非空 clientInfo.name === 'orca'
    const initFrame = agent.frames.find((frame) => frame.method === 'initialize')
    expect(initFrame).toBeDefined()
    const initParams = InitializeRequestSchema.parse(initFrame!.params)
    expect(initParams.clientInfo?.name).toBe('orca')
    expect(initParams.clientInfo?.version.trim().length).toBeGreaterThan(0)

    // 2. session/new 仅透传 stdio MCP，过滤 HTTP/SSE 防止 -32602
    const newSessionFrame = agent.frames.find((frame) => frame.method === 'session/new')
    expect(newSessionFrame).toBeDefined()
    const newSessionParams = NewSessionRequestSchema.parse(newSessionFrame!.params)
    expect(newSessionParams.mcpServers.map((server) => server.name)).toEqual(['figma'])

    // 3. 启动期 permissionMode='auto' 已向 _permissions 写入 'ask_risky'，再验证 ask_always / always_allow / plan 切换
    expect(configured).toEqual(['ask_risky'])
    expect(session.options.reportedPermissionMode(DOUBAO_PERMISSION_MODE_VALUES)).toBe('auto')
    await session.connection.setConfigOption('_permissions', DOUBAO_PERMISSION_MODE_VALUES.ask)
    await session.connection.setConfigOption(
      '_permissions',
      DOUBAO_PERMISSION_MODE_VALUES['full-access']
    )
    expect(isAcpReadySession(session)).toBe(true)
    if (!isAcpReadySession(session)) {
      throw new Error('expected ready ACP session')
    }
    const appliedPlan = await applyAcpMessageOptions(
      session,
      { interactionMode: 'plan' },
      async (configId, value) => {
        const reply = await session.connection.setConfigOption(configId, value)
        session.options.adoptConfigOptions(reply.configOptions)
      },
      () => true
    )
    expect(appliedPlan).toBe(true)
    expect(configured).toEqual(['ask_risky', 'ask_always', 'always_allow', 'plan'])

    // 4. session/prompt 正常往返并结算
    agent.on('session/prompt', (frame) => {
      agent.notify('session/update', {
        sessionId: 'agent-1',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Hello from Doubao CLI!' }
        }
      })
      setImmediate(() => agent.reply(frame, { stopReason: 'end_turn' }))
    })
    session.turns!.dispatch(
      {
        clientMessageId: 'msg-1',
        prompt: [{ type: 'text', text: 'Ping' }],
        requestedAt: 1
      },
      'cancel'
    )
    for (let i = 0; i < 6; i += 1) {
      await tick()
    }
    expect(settled).toEqual([
      {
        clientMessageId: 'msg-1',
        providerIdentity: { provider: 'orca', clientMessageId: 'msg-1' }
      }
    ])
  })
})
