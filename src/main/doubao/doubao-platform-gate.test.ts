import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { providerDiagnosticOf } from '../../shared/agent-session/failures/agent-session-failure'
import { structuredChatUnavailableOnPlatform } from '../../shared/agent-session/capabilities/structured-chat-platform-support'
import {
  DOUBAO_SUPPORTED_TARGETS,
  doubaoUnsupportedPlatformError,
  evaluateDoubaoPlatformSupport,
  resolveDoubaoInstallDirectories
} from './doubao-platform-gate'

describe('doubao platform gate', () => {
  it('allows win32-x64, darwin-arm64, and linux-x64', () => {
    expect(DOUBAO_SUPPORTED_TARGETS).toEqual(['win32-x64', 'darwin-arm64', 'linux-x64'])
    expect(evaluateDoubaoPlatformSupport('win32', 'x64')).toEqual({
      supported: true,
      target: 'win32-x64'
    })
    expect(evaluateDoubaoPlatformSupport('darwin', 'arm64')).toEqual({
      supported: true,
      target: 'darwin-arm64'
    })
    expect(evaluateDoubaoPlatformSupport('linux', 'x64')).toEqual({
      supported: true,
      target: 'linux-x64'
    })
    expect(doubaoUnsupportedPlatformError('win32', 'x64')).toBeNull()
    expect(structuredChatUnavailableOnPlatform('doubao', 'win32', 'x64')).toBe(false)
    expect(structuredChatUnavailableOnPlatform('doubao', 'darwin', 'arm64')).toBe(false)
    expect(structuredChatUnavailableOnPlatform('doubao', 'linux', 'x64')).toBe(false)
  })

  it('rejects unsupported architectures with a user-facing diagnostic listing supported targets', () => {
    for (const [platform, arch] of [
      ['darwin', 'x64'],
      ['win32', 'arm64'],
      ['linux', 'arm64']
    ] as const) {
      const verdict = evaluateDoubaoPlatformSupport(platform, arch)
      expect(verdict.supported).toBe(false)
      if (!verdict.supported) {
        expect(verdict.actualTarget).toBe(`${platform}-${arch}`)
        expect(verdict.reason).toContain(`${platform}-${arch}`)
        expect(verdict.reason).toContain('win32-x64 / darwin-arm64 / linux-x64')
      }
      const error = doubaoUnsupportedPlatformError(platform, arch)
      expect(error).not.toBeNull()
      expect(providerDiagnosticOf(error)).toEqual({
        text: `Doubao CLI is not supported on ${platform}-${arch}. Supported targets: win32-x64 / darwin-arm64 / linux-x64.`,
        audience: 'person'
      })
      expect(structuredChatUnavailableOnPlatform('doubao', platform, arch)).toBe(true)
    }
  })

  it('resolves Windows npm global and LocalAppData directories without hardcoded path separators', () => {
    const homePath = join('C:', 'Users', 'dev')
    const appData = join('D:', 'Roaming')
    const dirs = resolveDoubaoInstallDirectories({
      env: { AppData: appData, LocalAppData: join('D:', 'Local') },
      homePath,
      platform: 'win32'
    })
    expect(dirs).toContain(join(appData, 'npm'))
    expect(dirs).toContain(join(homePath, 'AppData', 'Roaming', 'npm'))
    expect(dirs).toContain(join('D:', 'Local', 'doubao', 'bin'))
  })

  it('resolves macOS .local/bin and version manager bin directories', () => {
    const homePath = join('Users', 'dev')
    const dirs = resolveDoubaoInstallDirectories({
      env: {},
      homePath,
      platform: 'darwin'
    })
    expect(dirs).toContain(join(homePath, '.local', 'bin'))
  })
})
