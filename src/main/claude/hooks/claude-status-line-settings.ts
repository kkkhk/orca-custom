import {
  createManagedCommandMatcher,
  removeManagedCommands
} from '../../agent-hooks/installation/commands/managed-hook-command-matching'
import type { HooksConfig } from '../../agent-hooks/installation/configuration/hook-config-schema'
import { isPlainObject } from '../../agent-hooks/installation/configuration/hooks-json-read'
import { getSharedManagedScriptPath } from '../../agent-hooks/installation/scripts/managed-hook-script-path'
import { CLAUDE_HOOK_SETTINGS, type ClaudeCompatibleHookSettings } from './hook-settings'

export type StatusLineSlotState = 'managed' | 'user' | 'empty'

/** 读取 Claude / 兼容 CLI 配置中 statusLine 槽位占用情况，保留用户自定义脚本。 */
export function getStatusLineSlotState(
  config: HooksConfig,
  scriptFileName: string
): StatusLineSlotState {
  const isManagedCommand = createManagedCommandMatcher(scriptFileName)
  const current = config.statusLine
  const currentCommand =
    isPlainObject(current) && typeof current.command === 'string' ? current.command : null
  if (!currentCommand) {
    return 'empty'
  }
  return isManagedCommand(currentCommand) ? 'managed' : 'user'
}

export function getStatusLineInstallMarkerPath(
  settings: ClaudeCompatibleHookSettings = CLAUDE_HOOK_SETTINGS,
  getBaseName: (s: ClaudeCompatibleHookSettings) => string
): string {
  return getSharedManagedScriptPath(`${getBaseName(settings)}.installed`)
}

export function applyManagedStatusLine(
  config: HooksConfig,
  command: string,
  scriptFileName: string
): HooksConfig {
  if (getStatusLineSlotState(config, scriptFileName) === 'user') {
    return config
  }
  return { ...config, statusLine: { type: 'command', command } }
}

export function removeManagedStatusLine(
  config: HooksConfig,
  scriptFileName: string
): { config: HooksConfig; changed: boolean } {
  const isManagedCommand = createManagedCommandMatcher(scriptFileName)
  const current = config.statusLine
  const currentCommand =
    isPlainObject(current) && typeof current.command === 'string' ? current.command : null
  if (!currentCommand || !isManagedCommand(currentCommand)) {
    return { config, changed: false }
  }
  const next = { ...config }
  delete next.statusLine
  return { config: next, changed: true }
}

export function removeManagedHooksHelper(
  config: HooksConfig,
  scriptFileName: string
): { config: HooksConfig; changed: boolean } {
  const nextHooks = { ...config.hooks }
  const isManagedCommand = createManagedCommandMatcher(scriptFileName)
  let changed = false

  for (const [eventName, definitions] of Object.entries(nextHooks)) {
    if (!Array.isArray(definitions)) {
      continue
    }
    const cleaned = removeManagedCommands(definitions, isManagedCommand)
    if (JSON.stringify(cleaned) !== JSON.stringify(definitions)) {
      changed = true
    }
    if (cleaned.length === 0) {
      delete nextHooks[eventName]
    } else {
      nextHooks[eventName] = cleaned
    }
  }

  return {
    config: { ...config, hooks: nextHooks },
    changed
  }
}
