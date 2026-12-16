import { homedir } from 'node:os'
import { join } from 'node:path'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'

/** 确保 PTY 终端启动 codebuddy / codebuddy-cn 时配置目录完全隔离，互不串号。 */
export function isolateCodeBuddyPtyEnv(
  launchAgent: string | undefined,
  env: Record<string, string>,
  envToDelete: string[],
  settings: GlobalSettings | undefined
): void {
  if (launchAgent !== 'codebuddy' && launchAgent !== 'codebuddy-cn') {
    return
  }
  const hasMatchingKey = (record: Readonly<Record<string, unknown>> | undefined): boolean =>
    Boolean(
      record &&
      Object.keys(record).some((key) =>
        process.platform === 'win32'
          ? key.toUpperCase() === 'CODEBUDDY_CONFIG_DIR'
          : key === 'CODEBUDDY_CONFIG_DIR'
      )
    )
  const userConfigured = hasMatchingKey(settings?.agentDefaultEnv?.[launchAgent])
  const matchingEnvKeys = Object.keys(env).filter((key) =>
    process.platform === 'win32'
      ? key.toUpperCase() === 'CODEBUDDY_CONFIG_DIR'
      : key === 'CODEBUDDY_CONFIG_DIR'
  )
  const currentValue = matchingEnvKeys.map((key) => env[key]).find(Boolean)
  const trailing = currentValue
    ?.trim()
    .replace(/[\\/]+$/u, '')
    .split(/[\\/]/)
    .at(-1)
    ?.toLowerCase()

  if (launchAgent === 'codebuddy-cn') {
    if (!userConfigured && (!currentValue || trailing === '.codebuddy')) {
      for (const key of matchingEnvKeys) {
        delete env[key]
      }
      env.CODEBUDDY_CONFIG_DIR = join(homedir(), '.codebuddy-cn')
    }
    return
  }

  // 国际版 codebuddy：若宿主环境继承了指向 .codebuddy-cn 的变量且用户未显式配置，则彻底移除
  if (!userConfigured && trailing === '.codebuddy-cn') {
    for (const key of matchingEnvKeys) {
      delete env[key]
    }
    for (const key of Object.keys(process.env)) {
      if (
        (process.platform === 'win32'
          ? key.toUpperCase() === 'CODEBUDDY_CONFIG_DIR'
          : key === 'CODEBUDDY_CONFIG_DIR') &&
        !envToDelete.includes(key)
      ) {
        envToDelete.push(key)
      }
    }
  }
}
