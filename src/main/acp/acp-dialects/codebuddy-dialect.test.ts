import { expect, it } from 'vitest'
import { CODEBUDDY_ACP_DIALECT } from './codebuddy-dialect'
import { AcpStructuredOptions } from '../options/acp-structured-options'
import { savedEffectiveEffort } from '../../../shared/agent-session/options/reconciliation/structured-agent-session-effective-effort'

it('reads CodeBuddy’s partial ACP levels without replacing a live menu or retiring a saved pick', () => {
  const session = new AcpStructuredOptions(CODEBUDDY_ACP_DIALECT)
  const high = { value: 'high', name: 'High' }
  const enabled = { value: 'enabled', name: 'On (default)' }
  session.adoptSession({
    models: {
      currentModelId: 'glm-5.3',
      availableModels: [
        { modelId: 'glm-5.3', name: 'GLM', _meta: { effortOptions: [high] } },
        { modelId: 'hy4std', name: 'HY', _meta: { effortOptions: [high] } }
      ]
    },
    configOptions: [
      {
        type: 'select',
        id: 'thought_level',
        category: 'thought_level',
        name: 'Deep Thinking',
        options: [high, enabled],
        currentValue: 'enabled'
      }
    ]
  })
  expect(session.read().models[1]!.chatEfforts).toBeUndefined()
  session.adoptConfigOptions([
    {
      type: 'select',
      id: 'model',
      category: 'model',
      name: 'Model',
      currentValue: 'glm-5.3',
      options: [
        { value: 'glm-5.3', name: 'GLM' },
        { value: 'hy4std', name: 'HY' }
      ]
    },
    ...session.configOptions
  ])
  const { models } = session.read()
  expect(models[0]!.efforts.map(({ value }) => value)).toEqual(['high', 'enabled'])
  expect(models[1]!.efforts).toEqual([])
  expect(models[1]!.chatEfforts).toEqual([{ value: 'high', label: 'High' }])
  expect(
    savedEffectiveEffort({ model: 'hy4std', effort: 'disabled' }, 'codebuddy', {
      inventory: { origin: 'live-session', models, fetchedAt: 1 },
      listedModelIds: ['glm-5.3', 'hy4std']
    })
  ).toBe('disabled')
})

it('normalizes toolName and Bash rawResponse under both codebuddy.ai and codebuddy.cn metadata namespaces', () => {
  const cnUpdate = {
    sessionUpdate: 'tool_call_update' as const,
    toolCallId: 'call-1',
    status: 'completed' as const,
    rawOutput: {
      type: 'text' as const,
      text: 'Stdout: ok\nStderr: warn\nExit Code: 2\nSignal: none'
    },
    content: [{ type: 'content' as const, content: { type: 'text' as const, text: 'raw' } }],
    _meta: {
      'codebuddy.cn/toolName': 'Bash',
      'codebuddy.cn/rawResponse': { exitCode: 2 }
    }
  }
  expect(CODEBUDDY_ACP_DIALECT.toolName?.(cnUpdate)).toBe('Bash')
  const normalized = CODEBUDDY_ACP_DIALECT.normalizeToolUpdate?.(cnUpdate)
  expect(normalized?.status).toBe('failed')
  expect(normalized?.rawOutput).toEqual({ stdout: 'ok', stderr: 'warn', exitCode: 2 })
  expect(normalized?.content).toEqual([])
})

it('resolves unlisted default-model alias to the session current concrete model so China accounts never send invalid default-model', () => {
  const session = new AcpStructuredOptions(CODEBUDDY_ACP_DIALECT)
  session.adoptSession({
    models: {
      currentModelId: 'hy4std',
      availableModels: [
        { modelId: 'hy4std', name: 'HY 4 Std' },
        { modelId: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' }
      ]
    },
    configOptions: [
      {
        type: 'select',
        id: 'model',
        category: 'model',
        name: 'Model',
        currentValue: 'hy4std',
        options: [
          { value: 'hy4std', name: 'HY 4 Std' },
          { value: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' }
        ]
      }
    ]
  })
  const write = session.write('model', 'default-model')
  expect(write).toEqual({ method: 'config', configId: 'model', value: 'hy4std' })
  // 当前会话已是 hy4std 时应命中 satisfied write，不再向 CodeBuddy 发出无效的 set_config_option
  expect(session.adoptSatisfiedWrite('model', 'default-model', write!)).toBe(true)
  // 显式选择真实模型时仍正常切换
  expect(session.write('model', 'deepseek-v4-pro')).toEqual({
    method: 'config',
    configId: 'model',
    value: 'deepseek-v4-pro'
  })
})
