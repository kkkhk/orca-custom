import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { isValidEnvironmentVariableName } from '../shell/launch/environment-overlay'
import { NATIVE_CHAT_AGENTS } from '../agent-launch/permissions/agent-chat-permission-support'
import { TUI_AGENT_CONFIG } from '../agent-launch/catalog/tui-agent-config'

const CUSTOM_ACP_ID_PATTERN = /^[a-z0-9][a-z0-9-_]{1,39}$/
const SHELL_META_PATTERN = /[;&|`$><\r\n]/

const BUILTIN_AGENT_ID_SET = new Set<string>([
  ...NATIVE_CHAT_AGENTS,
  ...Object.keys(TUI_AGENT_CONFIG)
])

export const CUSTOM_ACP_TRANSPORT_VALUES = ['stdio', 'http'] as const
export type CustomAcpTransport = (typeof CUSTOM_ACP_TRANSPORT_VALUES)[number]

export type CustomAcpAgentPreset = {
  id: string
  displayName: string
  command: string
  args: string[]
  env?: Record<string, string>
  configDirEnvVar?: string
  defaultConfigDirRelativePath?: string
  mcpAllowedTransports?: CustomAcpTransport[]
  withheldCommands?: string[]
  loginCommand?: string[]
  enabled?: boolean
}

export const CustomAcpAgentPresetSchema = lazyZodSchema(() =>
  z
    .object({
      id: z
        .string()
        .trim()
        .regex(
          CUSTOM_ACP_ID_PATTERN,
          'Custom ACP preset id must be 2–40 lowercase [a-z0-9-_] chars'
        )
        .refine(
          (id) => !BUILTIN_AGENT_ID_SET.has(id),
          'Custom ACP preset id cannot collide with a built-in agent'
        ),
      displayName: z.string().trim().min(1).max(80),
      command: z
        .string()
        .trim()
        .min(1)
        .max(260)
        .refine((cmd) => !SHELL_META_PATTERN.test(cmd), 'Command cannot contain shell operators'),
      args: z.array(z.string().max(512)).max(64).default([]),
      env: z
        .record(
          z.string().refine((key) => isValidEnvironmentVariableName(key), 'Invalid env key'),
          z.string().max(4096)
        )
        .optional(),
      configDirEnvVar: z
        .string()
        .trim()
        .refine((key) => isValidEnvironmentVariableName(key), 'Invalid configDirEnvVar')
        .optional(),
      defaultConfigDirRelativePath: z.string().trim().min(1).max(160).optional(),
      mcpAllowedTransports: z.array(z.enum(CUSTOM_ACP_TRANSPORT_VALUES)).min(1).max(2).optional(),
      withheldCommands: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
      loginCommand: z.array(z.string().min(1).max(128)).max(16).optional(),
      enabled: z.boolean().optional()
    })
    .strict()
)

export const CustomAcpAgentPresetsSchema = lazyZodSchema(() =>
  z.array(CustomAcpAgentPresetSchema).max(32)
)

/** 归一化持久化配置中的 customAcpPresets，剔除重复 id 或非法配置项，绝不抛错崩溃。 */
export function normalizeCustomAcpAgentPresets(value: unknown): CustomAcpAgentPreset[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const seen = new Set<string>()
  const normalized: CustomAcpAgentPreset[] = []
  for (const entry of value) {
    const parsed = CustomAcpAgentPresetSchema.safeParse(entry)
    if (!parsed.success || seen.has(parsed.data.id)) {
      continue
    }
    seen.add(parsed.data.id)
    normalized.push(parsed.data)
  }
  return normalized
}
