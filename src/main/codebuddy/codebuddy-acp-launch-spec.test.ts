import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CODEBUDDY_CN_LAUNCH_SPEC,
  CODEBUDDY_CN_VARIANT,
  CODEBUDDY_GLOBAL_VARIANT,
  CODEBUDDY_LAUNCH_SPEC,
  createCodeBuddyAccountBinding,
  resolveCodeBuddyInstallDirectories
} from './codebuddy-acp-launch-spec'

describe('CodeBuddy global vs China dual-region isolation', () => {
  it('resolves distinct config directories on macOS and Windows without cross-contamination', async () => {
    const macGlobal = createCodeBuddyAccountBinding(CODEBUDDY_GLOBAL_VARIANT, {
      homePath: () => '/Users/dev',
      platform: 'darwin'
    })
    const macCn = createCodeBuddyAccountBinding(CODEBUDDY_CN_VARIANT, {
      homePath: () => '/Users/dev',
      platform: 'darwin'
    })

    const globalHome = await macGlobal.resolve({
      launchEnv: { CODEBUDDY_CONFIG_DIR: '/Users/dev/.codebuddy-cn' },
      stateDirectory: '/tmp/orca'
    })
    const cnHome = await macCn.resolve({
      launchEnv: { CODEBUDDY_CONFIG_DIR: '/Users/dev/.codebuddy' },
      stateDirectory: '/tmp/orca'
    })

    expect(globalHome).toEqual({
      variable: 'CODEBUDDY_CONFIG_DIR',
      path: '/Users/dev/.codebuddy'
    })
    expect(cnHome).toEqual({
      variable: 'CODEBUDDY_CONFIG_DIR',
      path: '/Users/dev/.codebuddy-cn'
    })
    // 国际版默认目录保持不设置 CODEBUDDY_CONFIG_DIR，同时剥离来自父环境的国内版路径
    expect(
      macGlobal.environment(globalHome, { CODEBUDDY_CONFIG_DIR: '/Users/dev/.codebuddy-cn' })
    ).toEqual({})
    // 国内版始终显式注入独立目录
    expect(macCn.environment(cnHome, { PATH: '/usr/bin' })).toEqual({
      PATH: '/usr/bin',
      CODEBUDDY_CONFIG_DIR: '/Users/dev/.codebuddy-cn'
    })
  })

  it('handles Windows case-insensitive CODEBUDDY_CONFIG_DIR variants and concurrent isolation', async () => {
    const winGlobal = createCodeBuddyAccountBinding(CODEBUDDY_GLOBAL_VARIANT, {
      homePath: () => String.raw`C:\Users\dev`,
      platform: 'win32'
    })
    const winCn = createCodeBuddyAccountBinding(CODEBUDDY_CN_VARIANT, {
      homePath: () => String.raw`C:\Users\dev`,
      platform: 'win32'
    })

    const [globalHome, cnHome] = await Promise.all([
      winGlobal.resolve({
        launchEnv: { codebuddy_config_dir: String.raw`C:\Users\dev\.codebuddy-cn` },
        stateDirectory: String.raw`C:\orca`
      }),
      winCn.resolve({
        launchEnv: { codebuddy_config_dir: String.raw`C:\Users\dev\.codebuddy` },
        stateDirectory: String.raw`C:\orca`
      })
    ])

    expect(globalHome).toEqual({
      variable: 'CODEBUDDY_CONFIG_DIR',
      path: String.raw`C:\Users\dev\.codebuddy`
    })
    expect(cnHome).toEqual({
      variable: 'CODEBUDDY_CONFIG_DIR',
      path: String.raw`C:\Users\dev\.codebuddy-cn`
    })

    const globalEnv = winGlobal.environment(globalHome, {
      codebuddy_config_dir: String.raw`C:\Users\dev\.codebuddy-cn`,
      PATH: 'C:\\Windows'
    })
    const cnEnv = winCn.environment(cnHome, {
      codebuddy_config_dir: String.raw`C:\Users\dev\.codebuddy`,
      PATH: 'C:\\Windows'
    })

    expect(globalEnv).toEqual({ PATH: 'C:\\Windows' })
    expect(cnEnv).toEqual({
      PATH: 'C:\\Windows',
      CODEBUDDY_CONFIG_DIR: String.raw`C:\Users\dev\.codebuddy-cn`
    })
    expect('codebuddy_config_dir' in cnEnv).toBe(false)
  })

  it('keeps binary shared while isolating sessionHistory, scrubEnvironment, and installDirectories', () => {
    expect(CODEBUDDY_LAUNCH_SPEC.command).toBe('codebuddy')
    expect(CODEBUDDY_CN_LAUNCH_SPEC.command).toBe('codebuddy')
    expect(CODEBUDDY_LAUNCH_SPEC.sessionHistory.rowAgents).toEqual(['codebuddy'])
    expect(CODEBUDDY_CN_LAUNCH_SPEC.sessionHistory.rowAgents).toEqual(['codebuddy-cn'])

    const scrubbedGlobal = CODEBUDDY_LAUNCH_SPEC.scrubEnvironment?.(
      {},
      { CODEBUDDY_CONFIG_DIR: join('/Users/dev', '.codebuddy-cn') }
    )
    expect(scrubbedGlobal).toContain('CODEBUDDY_CONFIG_DIR')

    const winDirs = resolveCodeBuddyInstallDirectories({
      env: { APPDATA: String.raw`C:\Users\dev\AppData\Roaming` },
      homePath: String.raw`C:\Users\dev`,
      platform: 'win32'
    })
    expect(winDirs).toContain(String.raw`C:\Users\dev\AppData\Roaming\npm`)
    expect(winDirs).toContain(String.raw`C:\Users\dev\AppData\Local\codebuddy\bin`)
  })
})
