/** ACP 会话打开时的 MCP 传输层协商与过滤策略 */
export type AcpMcpTransport = 'stdio' | 'http' | 'sse'

export type AcpMcpTransportPolicy = {
  /**
   * 当目标 Agent 的 initialize 响应省略 agentCapabilities.mcpCapabilities 时，
   * 额外视作支持的非 stdio 传输协议（默认为空数组，严格遵循 ACP 规范的 stdio-only 默认值；
   * 仅 Hermes 与 Droid 历史兼容配置为 ['http']）。
   */
  readonly unadvertisedTransports?: readonly ('http' | 'sse')[]
  /**
   * 按 Agent 显式限定的最大允许传输协议集合（客户端硬开关）。
   * 若配置为 ['stdio']，即使 Agent 声称支持 http/sse 也强制过滤为仅 stdio。
   */
  readonly allowedTransports?: readonly AcpMcpTransport[]
}
