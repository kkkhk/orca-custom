import { agentArgTerminatorIndex } from '../../agent-session/options/launch/agent-session-option-agent-args'
import {
  quoteStartupArg,
  tokenizeStartupCommand,
  type AgentStartupShell
} from './tui-agent-startup-shell'
import type { TuiAgent } from '../catalog/tui-agent'

/** 将已去除默认值的 token 与保留尾部追加项安全拼接并二次校验分词一致性。 */
export function assembleMergedAgentArgsCommand(input: {
  agent: TuiAgent
  keptTokens: readonly string[]
  extraTokens: readonly string[]
  shell: AgentStartupShell
}): { ok: true; agentArgs: string } | { ok: false; error: string } {
  const terminator = agentArgTerminatorIndex(input.agent, input.keptTokens)
  const merged = [
    ...input.keptTokens.slice(0, terminator),
    ...input.extraTokens,
    ...input.keptTokens.slice(terminator)
  ]
  const agentArgs = merged.map((token) => quoteStartupArg(token, input.shell)).join(' ')
  const reparsed = tokenizeStartupCommand(agentArgs, input.shell)
  if (
    !reparsed.ok ||
    reparsed.tokens.length !== merged.length ||
    reparsed.tokens.some((token, index) => token !== merged[index])
  ) {
    return {
      ok: false,
      error: "This host's default agent arguments can't be combined with extra arguments."
    }
  }
  return { ok: true, agentArgs }
}
