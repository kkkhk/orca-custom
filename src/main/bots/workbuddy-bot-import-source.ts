import { lstat, readdir, readFile, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import {
  botNameFromId,
  type BotImportCandidate,
  type BotImportCompatibilityWarning,
  type BotImportSource
} from '../../shared/bots/bot-import'
import {
  inspectWorkBuddyCompatibilityFromFiles,
  type WorkBuddyMetadataFileInput
} from '../../shared/bots/workbuddy-import-compatibility'

const WORKBUDDY_META_FILES = [
  'workspace-state.json',
  'workspace.json',
  'profile.json',
  'agent.json',
  'mcp-tool-list.json',
  'failover.json'
] as const

const WORKBUDDY_WORKSPACE_MARKERS = [
  'IDENTITY.md',
  'SOUL.md',
  'USER.md',
  'MEMORY.md',
  'BOOTSTRAP.md',
  'workspace-state.json',
  'workspace.json'
] as const

const MAX_WORKBUDDY_META_BYTES = 128 * 1024

async function isDirectory(path: string): Promise<boolean> {
  return stat(path).then(
    (entry) => entry.isDirectory(),
    () => false
  )
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false
  )
}

async function childFolders(path: string): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => [])
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort()
}

function tilde(path: string, home: string): string {
  return path === home
    ? '~'
    : path.startsWith(`${home}${sep}`)
      ? `~${path.slice(home.length)}`
      : path
}

async function identityName(workspace: string): Promise<string | null> {
  const text = await readFile(join(workspace, 'IDENTITY.md'), 'utf8').catch(() => null)
  const match = text?.match(/^[ \t*-]*\**name\**[ \t]*:[ \t]*\**[ \t]*(.+?)[ \t]*$/im)
  const name = match?.[1]?.replace(/\*+$/, '').trim()
  return name && name.length <= 120 && !name.startsWith('(') ? name : null
}

async function readSafeWorkBuddyMetaFiles(
  folder: string,
  prefix: string
): Promise<WorkBuddyMetadataFileInput[]> {
  const results: WorkBuddyMetadataFileInput[] = []
  for (const fileName of WORKBUDDY_META_FILES) {
    const filePath = join(folder, fileName)
    const linkStats = await lstat(filePath).catch(() => null)
    if (!linkStats || linkStats.isSymbolicLink() || !linkStats.isFile()) {
      continue
    }
    if (linkStats.size > MAX_WORKBUDDY_META_BYTES) {
      results.push({
        fileName,
        relativePath: prefix ? `${prefix}/${fileName}` : fileName,
        content: '{"oversized": true}'
      })
      continue
    }
    const content = await readFile(filePath, 'utf8').catch(() => null)
    if (content !== null) {
      results.push({
        fileName,
        relativePath: prefix ? `${prefix}/${fileName}` : fileName,
        content
      })
    }
  }
  return results
}

async function isWorkBuddyCandidateFolder(folder: string): Promise<boolean> {
  for (const marker of WORKBUDDY_WORKSPACE_MARKERS) {
    if (await exists(join(folder, marker))) {
      return true
    }
  }
  return (await isDirectory(join(folder, 'skills'))) || (await isDirectory(join(folder, 'memory')))
}

function mergeWarnings(
  ...lists: readonly (readonly BotImportCompatibilityWarning[])[]
): BotImportCompatibilityWarning[] {
  const out: BotImportCompatibilityWarning[] = []
  const seen = new Set<string>()
  for (const list of lists) {
    for (const item of list) {
      const key = `${item.category}:${item.field}:${item.sourcePath ?? ''}`
      if (!seen.has(key)) {
        seen.add(key)
        out.push(item)
      }
    }
  }
  return out
}

function deriveWorkBuddyDisplayName(agentId: string): string {
  if (/^user-[0-9a-f-]+-personal$/i.test(agentId)) {
    return 'WorkBuddy Personal'
  }
  if (/^user-[0-9a-f-]+$/i.test(agentId)) {
    return 'WorkBuddy User'
  }
  if (agentId === 'default') {
    return 'WorkBuddy'
  }
  return botNameFromId(agentId)
}

/** 扫描 ~/.workbuddy 下的独立用户/工作区并抽取非敏感兼容性提示，绝不静默丢弃字段。 */
export async function scanWorkBuddyImportSource(
  home: string,
  maxBotsPerApp = 24
): Promise<BotImportSource | null> {
  const root = join(home, '.workbuddy')
  if (!(await isDirectory(root))) {
    return null
  }

  const rootMetaFiles = await readSafeWorkBuddyMetaFiles(root, '')
  const rootWarnings = inspectWorkBuddyCompatibilityFromFiles(rootMetaFiles)

  const candidates: { agent: string; folder: string; labelPrefix: string }[] = []
  const seenFolders = new Set<string>()
  const pushCandidate = (agent: string, folder: string, labelPrefix: string): void => {
    if (!seenFolders.has(folder) && candidates.length < maxBotsPerApp) {
      seenFolders.add(folder)
      candidates.push({ agent, folder, labelPrefix })
    }
  }

  for (const folderName of await childFolders(root)) {
    if (folderName.startsWith('user-')) {
      const folder = join(root, folderName)
      if (await isWorkBuddyCandidateFolder(folder)) {
        pushCandidate(folderName, folder, folderName)
      }
    }
  }

  for (const container of ['agents', 'workspaces', 'profiles'] as const) {
    const containerDir = join(root, container)
    for (const child of await childFolders(containerDir)) {
      const folder = join(containerDir, child)
      if (await isWorkBuddyCandidateFolder(folder)) {
        pushCandidate(child, folder, `${container}/${child}`)
      }
    }
  }

  if (candidates.length === 0) {
    const workspaceSubdir = join(root, 'workspace')
    if (
      (await isDirectory(workspaceSubdir)) &&
      (await isWorkBuddyCandidateFolder(workspaceSubdir))
    ) {
      pushCandidate('default', workspaceSubdir, 'workspace')
    } else if (await isWorkBuddyCandidateFolder(root)) {
      pushCandidate('default', root, '')
    }
  }

  const bots: BotImportCandidate[] = []
  for (const candidate of candidates) {
    const metaFiles =
      candidate.folder === root
        ? rootMetaFiles
        : await readSafeWorkBuddyMetaFiles(candidate.folder, candidate.labelPrefix)
    const candidateWarnings = mergeWarnings(
      rootWarnings,
      inspectWorkBuddyCompatibilityFromFiles(metaFiles)
    )
    bots.push({
      agent: candidate.agent,
      name: (await identityName(candidate.folder)) ?? deriveWorkBuddyDisplayName(candidate.agent),
      path: tilde(candidate.folder, home),
      absolutePath: candidate.folder,
      ...(candidateWarnings.length > 0 ? { compatibilityWarnings: candidateWarnings } : {})
    })
  }

  return {
    app: 'workbuddy',
    home: tilde(root, home),
    bots,
    ...(rootWarnings.length > 0 ? { compatibilityWarnings: rootWarnings } : {})
  }
}
