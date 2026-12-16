import { describe, expect, it } from 'vitest'
import {
  inspectWorkBuddyCompatibilityFromFiles,
  mapWorkBuddyWarningsToPlanItems
} from './workbuddy-import-compatibility'

describe('workbuddy-import-compatibility', () => {
  it('surfaces known and unknown incompatible fields without silently dropping them', () => {
    const warnings = inspectWorkBuddyCompatibilityFromFiles([
      {
        fileName: 'workspace-state.json',
        relativePath: 'user-5bfe3474-personal/workspace-state.json',
        content: JSON.stringify({
          name: 'WorkBuddy Personal',
          workspacePath: '/Users/demo/project',
          schedules: [{ cron: '0 9 * * *' }],
          channels: { wecom: { enabled: true } },
          legacyPluginFlags: { autoUpload: true }
        })
      },
      {
        fileName: 'mcp-tool-list.json',
        relativePath: 'mcp-tool-list.json',
        content: JSON.stringify([
          { name: 'filesystem', transport: 'stdio' },
          { name: 'enterprise-bus', transport: 'websocket' }
        ])
      }
    ])

    expect(warnings.map((w) => [w.field, w.category])).toEqual([
      ['schedules', 'changed'],
      ['channels', 'changed'],
      ['legacyPluginFlags', 'stays'],
      ['mcp.enterprise-bus.transport(websocket)', 'changed']
    ])

    const planItems = mapWorkBuddyWarningsToPlanItems(warnings)
    expect(planItems).toHaveLength(4)
    expect(planItems[0]).toMatchObject({
      group: 'changed',
      what: 'WorkBuddy: schedules'
    })
  })

  it('reports malformed JSON as a stays warning without crashing', () => {
    const warnings = inspectWorkBuddyCompatibilityFromFiles([
      {
        fileName: 'agent.json',
        content: '{ invalid json'
      },
      {
        fileName: 'failover.json',
        content: JSON.stringify({ fallbackChain: ['a', 'b'] })
      }
    ])

    expect(warnings).toEqual([
      expect.objectContaining({
        field: 'agent.json',
        category: 'stays'
      }),
      expect.objectContaining({
        field: 'failover',
        category: 'stays'
      })
    ])
  })
})
