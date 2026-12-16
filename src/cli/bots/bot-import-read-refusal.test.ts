import { describe, expect, it } from 'vitest'
import { botImportReadRefusal } from './bot-import-read-refusal'

describe('what an importing bot may read', () => {
  it('refuses key, login and chat-history files, and reads notes', () => {
    for (const path of [
      '/h/.openclaw/.env',
      '/h/.hermes/auth.json',
      '/h/.openclaw/agents/main/agent/auth-profiles.json',
      '/h/.openclaw/credentials/whatsapp/creds.json',
      '/h/.openclaw/devices/paired.json',
      '/h/.openclaw/identity/device.json',
      '/h/.hermes/sessions/1.jsonl',
      '/h/.openclaw/workspace/skills/pr-digest/.env',
      '/h/OpenBot/openbot.db',
      '/h/.openclaw/openclaw.json',
      '/h/.hermes/config.yaml',
      '/h/.workbuddy/keyblob',
      '/h/.workbuddy/workbuddy.db',
      '/h/.workbuddy/edge-sync-mapping-v4.db',
      '/h/.workbuddy/local_storage/state.json',
      '/h/.workbuddy/security/keys.json',
      '/h/.workbuddy/wbipc/socket.json',
      '/h/.workbuddy/sessions/chat-1.jsonl',
      '/h/.workbuddy/device-id',
      '/h/.workbuddy/device-id.machine',
      '/h/.workbuddy/login-device-nonce',
      '/h/.workbuddy/qimei-cache.json',
      '/h/.workbuddy/user-state.json'
    ]) {
      expect(botImportReadRefusal(path), path).not.toBeNull()
    }
    for (const path of [
      '/h/.openclaw/workspace/MEMORY.md',
      '/h/.hermes/memories/USER.md',
      '/h/.workbuddy/user-5bfe3474-personal/SOUL.md',
      '/h/.workbuddy/user-5bfe3474-personal/IDENTITY.md',
      '/h/.workbuddy/user-5bfe3474-personal/USER.md',
      '/h/.workbuddy/user-5bfe3474-personal/MEMORY.md',
      '/h/.workbuddy/user-5bfe3474-personal/BOOTSTRAP.md',
      '/h/.workbuddy/user-5bfe3474-personal/workspace-state.json',
      '/h/.workbuddy/skills/review/SKILL.md',
      '/h/.workbuddy/memory/notes.md'
    ]) {
      expect(botImportReadRefusal(path), path).toBeNull()
    }
  })
})
