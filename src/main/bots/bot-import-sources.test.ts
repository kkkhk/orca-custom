import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findBotImportSources } from './bot-import-sources'

let home = ''

afterEach(() => rmSync(home, { recursive: true, force: true }))

function openClawWorkspace(folder: string, identity: string): void {
  const workspace = join(home, '.openclaw', folder)
  mkdirSync(workspace, { recursive: true })
  writeFileSync(join(workspace, 'IDENTITY.md'), identity)
}

describe('OpenClaw IDENTITY.md names', () => {
  it('reads a filled Name line and skips an unfilled one', async () => {
    home = mkdtempSync(join(tmpdir(), 'bot-import-'))
    mkdirSync(join(home, '.openclaw', 'agents', 'main'), { recursive: true })
    mkdirSync(join(home, '.openclaw', 'agents', 'work'), { recursive: true })
    // OpenClaw's seeded template, every field still blank.
    openClawWorkspace(
      'workspace',
      '# IDENTITY.md - Who Am I?\n\n- **Name:**\n- **Creature:**\n- **Vibe:**\n'
    )
    openClawWorkspace('workspace-work', '# IDENTITY.md - Who Am I?\n\n- **Name:** Molty\n')

    const [source] = await findBotImportSources({ home, platform: 'linux', env: {} }, [])

    expect(source.bots.map((bot) => [bot.agent, bot.name])).toEqual([
      ['main', 'Main'],
      ['work', 'Molty']
    ])
  })
})

describe('WorkBuddy (~/.workbuddy) discovery & compatibility warnings', () => {
  it('discovers user-* and workspaces/* folders while surfacing incompatible fields and malformed JSON', async () => {
    home = mkdtempSync(join(tmpdir(), 'bot-import-wb-'))
    const personalDir = join(home, '.workbuddy', 'user-5bfe3474-personal')
    mkdirSync(personalDir, { recursive: true })
    writeFileSync(join(personalDir, 'SOUL.md'), 'Helpful peer.\n')
    writeFileSync(
      join(personalDir, 'workspace-state.json'),
      JSON.stringify({
        name: 'Personal Assistant',
        schedules: [{ cron: '0 8 * * 1-5' }],
        unknownWorkBuddyPlugin: { enabled: true }
      })
    )
    writeFileSync(join(home, '.workbuddy', 'failover.json'), '{ malformed json')

    const customWs = join(home, '.workbuddy', 'workspaces', 'research')
    mkdirSync(customWs, { recursive: true })
    writeFileSync(join(customWs, 'IDENTITY.md'), '# IDENTITY.md\n\n- **Name:** Deep Reader\n')

    const sources = await findBotImportSources({ home, platform: 'darwin', env: {} }, [])
    const wb = sources.find((s) => s.app === 'workbuddy')

    expect(wb).toBeDefined()
    expect(wb?.home).toBe('~/.workbuddy')
    expect(wb?.compatibilityWarnings).toEqual([
      expect.objectContaining({ field: 'failover.json', category: 'stays' })
    ])
    expect(wb?.bots.map((b) => [b.agent, b.name])).toEqual([
      ['user-5bfe3474-personal', 'WorkBuddy Personal'],
      ['research', 'Deep Reader']
    ])
    const personal = wb?.bots.find((b) => b.agent === 'user-5bfe3474-personal')
    expect(personal?.compatibilityWarnings?.map((w) => w.field)).toEqual([
      'failover.json',
      'schedules',
      'unknownWorkBuddyPlugin'
    ])
  })
})
