import type { AcpAgentError } from '../transport/acp-errors'

/** What the agent's own model command reported: the model it now runs, or why it refused. */
export type AcpModelCommandReply =
  | { applied: string }
  | { refused: 'notSignedIn' | 'modelUnavailable'; detail: string }

/** The agent's own model command, for selections its model option cannot name. */
export type AcpModelCommand = {
  /** Only the model option's own "unknown model" refusal sends the value to the command. */
  refusedByOption(error: AcpAgentError): boolean
  /** The prompt failed because no model resolved, not because the agent is signed out. */
  noModel(error: AcpAgentError): boolean
  /** The first release whose command resolves what its option refuses; older ones take ids only. */
  resolvesSelectorsFrom: string
  text(value: string): string
  reply(text: string): AcpModelCommandReply
}

/** 将未列在会话真实模型列表中的静态默认别名（如 CodeBuddy 的 default-model）解析为当前默认模型。 */
export type AcpUnlistedModelAliasResolver = (
  value: string,
  rawModels: readonly { id: string }[],
  rawCurrent: string | undefined
) => string | undefined
