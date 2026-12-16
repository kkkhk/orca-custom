export type DshAcpRuntimeMode = 'profile' | 'native'

export type DshAcpResolutionInput = {
  env?: Readonly<Record<string, string | undefined>>
  supportsNativeAcp?: boolean
}

export type DshAcpResolution = {
  mode: DshAcpRuntimeMode
  command: 'dsh'
  args: readonly string[]
}

/**
 * 解析 DSH ACP 启动模式，支持从现有 `dsh --profile acp` 向原生 `packages/acp`（`dsh acp`）平滑演进：
 * - 显式设置 `DSH_ACP_MODE=native` 或宿主探测到原生 `packages/acp`（`supportsNativeAcp=true` 且未强制禁用）时走 `native` 轨道；
 * - 其他情况及默认保持 `dsh --profile acp`，确保严格向后兼容。
 */
export function detectDshAcpMode(input: DshAcpResolutionInput = {}): DshAcpRuntimeMode {
  const configured = input.env?.DSH_ACP_MODE?.trim().toLowerCase()
  if (configured === 'profile' || configured === 'legacy') {
    return 'profile'
  }
  if (configured === 'native' || configured === 'acp') {
    return 'native'
  }
  if (input.supportsNativeAcp === true) {
    return 'native'
  }
  return 'profile'
}

export function resolveDshAcpLaunchArgs(input: DshAcpResolutionInput = {}): DshAcpResolution {
  const mode = detectDshAcpMode(input)
  return {
    mode,
    command: 'dsh',
    args: mode === 'native' ? ['acp'] : ['--profile', 'acp']
  }
}
