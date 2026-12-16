/** 豆包 CLI 官方支持的宿主平台与 CPU 架构矩阵 */
export const DOUBAO_SUPPORTED_PLATFORM_TARGETS = ['win32-x64', 'darwin-arm64', 'linux-x64'] as const

export type DoubaoSupportedPlatformTarget = (typeof DOUBAO_SUPPORTED_PLATFORM_TARGETS)[number]

const DOUBAO_SUPPORTED_PLATFORMS = new Set(['win32', 'darwin', 'linux'])
const DOUBAO_SUPPORTED_TARGET_SET = new Set<string>(DOUBAO_SUPPORTED_PLATFORM_TARGETS)

export function structuredChatUnavailableOnPlatform(
  agent: string,
  platform: string | null | undefined,
  arch?: string | null
): boolean {
  if (agent !== 'doubao' || !platform) {
    return false
  }
  if (arch) {
    return !DOUBAO_SUPPORTED_TARGET_SET.has(`${platform}-${arch}`)
  }
  return !DOUBAO_SUPPORTED_PLATFORMS.has(platform)
}
