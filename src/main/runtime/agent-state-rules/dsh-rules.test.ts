import { describe, expect, it } from 'vitest'
import {
  RAW_BUNDLED_AGENT_STATE_RULE_FILES,
  parseAgentStateRuleFiles
} from './agent-state-rules-catalog'
import { blockedAnchorLiterals, compileTextAnchors } from './agent-state-text-anchors'
import { showsIdleTitleAnchor } from './agent-state-title-anchors'

describe('agent-state-rules 内置规则与 dsh 规则回归测试', () => {
  it('全部内置规则文件必须通过严格的 Zod Schema 校验且可安全编译', () => {
    const parsed = parseAgentStateRuleFiles(RAW_BUNDLED_AGENT_STATE_RULE_FILES)
    const dshRuleFile = parsed.find((file) => file.id === 'dsh')
    expect(dshRuleFile).toBeDefined()
    expect(dshRuleFile?.profile?.hooks).toBe('turn-end')

    // 防止因规则锚点缺少 when.region 等字段在运行时抛出主进程未捕获异常
    const compiled = compileTextAnchors(parsed)
    expect(compiled.blocked.length).toBeGreaterThan(0)
    expect(() => blockedAnchorLiterals()).not.toThrow()
    expect(() => showsIdleTitleAnchor('Codex ready')).not.toThrow()
  })
})
