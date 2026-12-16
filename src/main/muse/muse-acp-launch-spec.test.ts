import { afterEach, describe, expect, it } from 'vitest'
import { createMuseAcpLaunchSpec } from './muse-acp-launch-spec'
import { acpLaunchSpecFor } from '../acp/launch/acp-launch-registry'
import {
  isNativeChatAgent,
  agentChatPermissionModes
} from '../../shared/agent-launch/permissions/agent-chat-permission-support'
import { BOT_AGENTS } from '../../shared/bots/bot-agents'
import { getAgentSessionOptionLaunchCatalog } from '../../shared/agent-session/options/agent-session-option-catalog'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'

describe('MUSE_LAUNCH_SPEC (ACP Chat, 托管目录, 隐私与计费护栏)', () => {
  afterEach(() => {
    // 无全局状态残留（createMuseAcpLaunchSpec 用局部 readPolicy）
  })

  it('已正确注册为原生 Chat 与 Bot 支持的 Agent，包含推理强度选项与登录引导', () => {
    expect(acpLaunchSpecFor('muse')).toBeDefined()
    expect(isNativeChatAgent('muse')).toBe(true)
    expect(BOT_AGENTS).toContain('muse')
    expect(agentChatPermissionModes('muse')?.modes).toEqual(['ask', 'full-access'])
    expect(agentSessionSetupFor('muse')?.loginCommand).toEqual(['muse', 'login'])
    const catalog = getAgentSessionOptionLaunchCatalog('muse')
    expect(catalog?.supportsWorkerLaunchPreferences).toBe(true)
    expect(catalog?.unknownModelOptions?.some((opt) => opt.id === 'effort')).toBe(true)
  })

  it('未确认隐私模式时，account.prepare 强制阻断静默启动；确认为 standard 后仅传 --contributor-mode off', async () => {
    const unconfirmedSpec = createMuseAcpLaunchSpec({
      readPolicy: () => ({ confirmedPrivacyMode: null, allowPaidApiFallback: false })
    })
    await expect(
      unconfirmedSpec.account.prepare?.({}, undefined, undefined, 'chat')
    ).rejects.toThrow(/muse_privacy_mode_unconfirmed/)

    expect(() => unconfirmedSpec.userLaunchArgs?.(['--contributor-mode', 'on'], {})).toThrow(
      /Forbidden silent switch/i
    )

    const standardSpec = createMuseAcpLaunchSpec({
      readPolicy: () => ({ confirmedPrivacyMode: 'standard', allowPaidApiFallback: false })
    })
    await expect(
      standardSpec.account.prepare?.({}, undefined, undefined, 'chat')
    ).resolves.toBeUndefined()

    const args = standardSpec.args({
      fullAccess: false,
      pluginDirs: [],
      model: 'muse-1'
    })
    expect(args).toEqual(['acp', '--contributor-mode', 'off', '--model', 'muse-1'])
  })

  it('默认禁用按量付费回退时剥离隐式 API Key 环境变量；Windows 降级 dialect 隐藏受限命令', () => {
    const spec = createMuseAcpLaunchSpec({
      platform: 'win32',
      readPolicy: () => ({ confirmedPrivacyMode: 'standard', allowPaidApiFallback: false })
    })
    const env: Record<string, string> = {
      MUSE_API_KEY: 'sk-secret',
      OPENAI_API_KEY: 'sk-openai',
      PATH: 'C:\\Muse'
    }
    const removed = spec.scrubEnvironment?.(env, { LLAMA_API_KEY: 'sk-inherited' })
    expect(env.MUSE_API_KEY).toBeUndefined()
    expect(env.OPENAI_API_KEY).toBeUndefined()
    expect(env.PATH).toBe('C:\\Muse')
    expect(removed).toEqual(
      expect.arrayContaining(['MUSE_API_KEY', 'OPENAI_API_KEY', 'LLAMA_API_KEY'])
    )
    expect(spec.dialect.withheldCommands).toContain('voice')
    expect(spec.dialect.withheldCommands).toContain('session-message')
  })
})
