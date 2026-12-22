import { afterEach, describe, expect, it } from 'vitest'
import {
  CustomAcpAgentPresetSchema,
  normalizeCustomAcpAgentPresets
} from '../../../shared/acp/custom-acp-agent-preset-schema'
import {
  acpLaunchSpecFor,
  customAcpLaunchSpecFor,
  getCustomAcpLaunchSpecs,
  setCustomAcpAgentPresets
} from '../launch/acp-launch-registry'
import { compileCustomAcpLaunchSpec } from './compile-custom-acp-launch-spec'

describe('custom-acp-agent-preset-schema & compiler', () => {
  afterEach(() => {
    setCustomAcpAgentPresets(undefined)
  })

  it('校验 ID 命名规则并拒绝与内置 Agent ID 冲突或包含 shell 注入字符的命令', () => {
    expect(
      CustomAcpAgentPresetSchema.safeParse({
        id: 'claude',
        displayName: 'Override Claude',
        command: 'my-cli',
        args: ['acp']
      }).success
    ).toBe(false)

    expect(
      CustomAcpAgentPresetSchema.safeParse({
        id: 'my-agent',
        displayName: 'Injected',
        command: 'cli; rm -rf /',
        args: []
      }).success
    ).toBe(false)

    const valid = CustomAcpAgentPresetSchema.safeParse({
      id: 'acme-coder',
      displayName: 'Acme Coder',
      command: 'acme-cli',
      args: ['acp', '--stdio'],
      configDirEnvVar: 'ACME_CODER_HOME',
      defaultConfigDirRelativePath: '.acme/coder',
      withheldCommands: ['billing']
    })
    expect(valid.success).toBe(true)
  })

  it('编译标准 AcpLaunchSpec 且支持隔离配置目录，同时不破坏 Phase 1~3 内置 Spec', async () => {
    const normalized = normalizeCustomAcpAgentPresets([
      {
        id: 'acme-coder',
        displayName: 'Acme Coder',
        command: 'acme-cli',
        args: ['acp'],
        configDirEnvVar: 'ACME_CODER_HOME',
        defaultConfigDirRelativePath: '.acme/coder',
        mcpAllowedTransports: ['stdio', 'http'],
        withheldCommands: ['logout']
      },
      {
        id: 'disabled-preset',
        displayName: 'Disabled',
        command: 'disabled-cli',
        args: [],
        enabled: false
      }
    ])

    expect(normalized).toHaveLength(2)
    const spec = compileCustomAcpLaunchSpec(normalized![0]!)
    expect(spec.mcpTransportPolicy).toEqual({ allowedTransports: ['stdio', 'http'] })
    expect(spec.dialect.withheldCommands).toEqual(['logout'])
    const home = await spec.account.resolve({
      launchEnv: { HOME: '/Users/tester' },
      stateDirectory: '/Users/tester/.orca'
    })
    expect(home).toEqual({
      variable: 'ACME_CODER_HOME',
      path: expect.stringMatching(/\.acme[\\/]+coder$/)
    })

    setCustomAcpAgentPresets(normalized)
    expect(getCustomAcpLaunchSpecs().map((entry) => entry.agent)).toEqual(['acme-coder'])
    expect(customAcpLaunchSpecFor('acme-coder')?.command).toBe('acme-cli')
    // 自定义预设可直接通过主查找入口 acpLaunchSpecFor 命中，同时 Phase 1~3 内置 Harness 保持完好无损。
    expect(acpLaunchSpecFor('acme-coder')?.command).toBe('acme-cli')
    expect(acpLaunchSpecFor('doubao')?.command).toBe('doubao')
    expect(acpLaunchSpecFor('codebuddy-cn')?.command).toBe('codebuddy')
    expect(acpLaunchSpecFor('muse')?.command).toBe('muse')
    expect(acpLaunchSpecFor('dsh')?.command).toBe('dsh')
  })
})
