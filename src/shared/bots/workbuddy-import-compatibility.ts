import type { BotImportCompatibilityWarning } from './bot-import'
import type { BotImportPlanInput } from './bot-import-cards'

export type WorkBuddyMetadataFileInput = {
  fileName: string
  relativePath?: string
  content: string
}

/** WorkBuddy 导入器可直接消费或安全忽略的顶层已知安全字段集合 */
const SUPPORTED_WORKBUDDY_TOP_LEVEL_KEYS = new Set([
  'id',
  'name',
  'displayName',
  'title',
  'description',
  'persona',
  'soul',
  'instructions',
  'systemPrompt',
  'memory',
  'memories',
  'skills',
  'abilities',
  'workspacePath',
  'workspaceDir',
  'workspaceId',
  'createdAt',
  'updatedAt',
  'lastActiveAt',
  'version',
  'schemaVersion'
])

/** 已知语义字段的显式兼容说明（不静默丢弃，全部向用户或导入计划透明展示） */
const KNOWN_INCOMPATIBLE_FIELD_ADVISORIES: Readonly<
  Record<string, { category: 'changed' | 'stays'; reason: string }>
> = {
  channels: {
    category: 'changed',
    reason: 'External WorkBuddy channels cannot transfer tokens; reconnect them in Orca Connectors.'
  },
  im: {
    category: 'changed',
    reason: 'WorkBuddy IM channel bindings require reconnecting in Orca Connectors.'
  },
  webhooks: {
    category: 'changed',
    reason: 'WorkBuddy webhook endpoints need rebinding in Orca Connectors.'
  },
  schedules: {
    category: 'changed',
    reason: 'WorkBuddy schedules will be recreated as paused Orca automations for review.'
  },
  cron: {
    category: 'changed',
    reason: 'Cron schedules require migrating into paused Orca automations.'
  },
  automations: {
    category: 'changed',
    reason: 'WorkBuddy automations map to paused Orca automations and may adjust triggers.'
  },
  failover: {
    category: 'stays',
    reason: 'WorkBuddy model failover chains stay in WorkBuddy; configure agents in Orca.'
  },
  providers: {
    category: 'stays',
    reason: 'WorkBuddy provider endpoints and billing keys stay in WorkBuddy.'
  },
  model: {
    category: 'stays',
    reason: 'WorkBuddy model binding stays behind; Orca uses your selected harness model.'
  },
  models: {
    category: 'stays',
    reason: 'WorkBuddy model catalog overrides stay behind in WorkBuddy.'
  },
  modelConfig: {
    category: 'stays',
    reason: 'WorkBuddy model configuration stays behind in WorkBuddy.'
  },
  sandboxes: {
    category: 'stays',
    reason: 'WorkBuddy sandbox runtime settings stay behind in WorkBuddy.'
  },
  sandbox: {
    category: 'stays',
    reason: 'WorkBuddy sandbox configuration stays behind in WorkBuddy.'
  },
  env: {
    category: 'stays',
    reason: 'Inline environment secrets are never imported; configure credentials inside Orca.'
  },
  mcpServers: {
    category: 'changed',
    reason: 'MCP server definitions import without secrets and may require stdio/http adaptation.'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function inspectMcpToolListPayload(
  parsed: unknown,
  file: WorkBuddyMetadataFileInput
): BotImportCompatibilityWarning[] {
  const warnings: BotImportCompatibilityWarning[] = []
  const entries = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.tools)
      ? parsed.tools
      : isRecord(parsed) && Array.isArray(parsed.mcpServers)
        ? parsed.mcpServers
        : isRecord(parsed) && isRecord(parsed.mcpServers)
          ? Object.entries(parsed.mcpServers).map(([name, val]) => ({
              name,
              ...(isRecord(val) ? val : {})
            }))
          : null

  if (!entries) {
    warnings.push({
      field: file.fileName,
      category: 'stays',
      reason: `Unrecognized WorkBuddy MCP tool list format in ${file.fileName}; tools must be reviewed manually.`,
      sourcePath: file.relativePath ?? file.fileName
    })
    return warnings
  }

  for (const item of entries) {
    if (!isRecord(item)) {
      warnings.push({
        field: `${file.fileName}[]`,
        category: 'stays',
        reason: `Non-object MCP tool entry in ${file.fileName} cannot be imported automatically.`,
        sourcePath: file.relativePath ?? file.fileName
      })
      continue
    }
    const toolName =
      typeof item.name === 'string' && item.name.trim() ? item.name.trim() : 'unnamed-mcp-tool'
    const transport =
      typeof item.transport === 'string'
        ? item.transport.trim().toLowerCase()
        : typeof item.type === 'string'
          ? item.type.trim().toLowerCase()
          : null
    if (transport && transport !== 'stdio' && transport !== 'http') {
      warnings.push({
        field: `mcp.${toolName}.transport(${transport})`,
        category: 'changed',
        reason: `MCP transport "${transport}" is not directly supported across all ACP harnesses and needs review.`,
        sourcePath: file.relativePath ?? file.fileName
      })
    }
  }
  return warnings
}

/**
 * 检查 WorkBuddy 非敏感配置文件的字段兼容性。
 * 遇到不兼容字段或损坏 JSON 时绝不静默丢弃或崩溃，全部返回结构化警告提示。
 */
export function inspectWorkBuddyCompatibilityFromFiles(
  files: readonly WorkBuddyMetadataFileInput[]
): BotImportCompatibilityWarning[] {
  const warnings: BotImportCompatibilityWarning[] = []
  const seenKeys = new Set<string>()

  const pushWarning = (warning: BotImportCompatibilityWarning): void => {
    const dedupeKey = `${warning.category}:${warning.field}:${warning.sourcePath ?? ''}`
    if (!seenKeys.has(dedupeKey)) {
      seenKeys.add(dedupeKey)
      warnings.push(warning)
    }
  }

  for (const file of files) {
    const sourcePath = file.relativePath ?? file.fileName
    let parsed: unknown
    try {
      parsed = JSON.parse(file.content.replace(/^\uFEFF/, ''))
    } catch {
      pushWarning({
        field: file.fileName,
        category: 'stays',
        reason: `Malformed JSON in ${file.fileName}; file stays in WorkBuddy and was not silently discarded.`,
        sourcePath
      })
      continue
    }

    if (file.fileName === 'mcp-tool-list.json') {
      for (const w of inspectMcpToolListPayload(parsed, file)) {
        pushWarning(w)
      }
      continue
    }

    if (file.fileName === 'failover.json') {
      pushWarning({
        field: 'failover',
        category: 'stays',
        reason:
          'WorkBuddy failover routing settings in failover.json stay in WorkBuddy and do not auto-apply in Orca.',
        sourcePath
      })
      continue
    }

    if (!isRecord(parsed)) {
      pushWarning({
        field: file.fileName,
        category: 'stays',
        reason: `Expected JSON object in ${file.fileName}; non-object config stays in WorkBuddy.`,
        sourcePath
      })
      continue
    }

    for (const key of Object.keys(parsed)) {
      if (SUPPORTED_WORKBUDDY_TOP_LEVEL_KEYS.has(key)) {
        continue
      }
      const advisory = KNOWN_INCOMPATIBLE_FIELD_ADVISORIES[key]
      if (advisory) {
        pushWarning({
          field: key,
          category: advisory.category,
          reason: advisory.reason,
          sourcePath
        })
      } else {
        pushWarning({
          field: key,
          category: 'stays',
          reason: `Unsupported WorkBuddy field "${key}" in ${file.fileName} is not imported automatically and stays in WorkBuddy.`,
          sourcePath
        })
      }
    }
  }

  return warnings
}

/** 将兼容性警告无损映射为 Bot Import Plan 条目，确保计划卡片也不丢弃任何提示。 */
export function mapWorkBuddyWarningsToPlanItems(
  warnings: readonly BotImportCompatibilityWarning[]
): BotImportPlanInput['items'] {
  return warnings.map((warning) => ({
    group: warning.category,
    what: `WorkBuddy: ${warning.field}`,
    ...(warning.category === 'changed' ? { to: 'Needs adjustment in Orca' } : {}),
    why: warning.reason
  }))
}
