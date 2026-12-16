import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ManagedDataAccountService } from './service'
import { museAcpAccountBinding } from '../muse/muse-acp-account-binding'

const tempRoots: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(dir)
  return dir
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('Muse 托管多账号隔离与安全凭证捕获', () => {
  it('捕获 Muse OAuth 凭证时隔离存储、设 0o600 权限并剥离 settings.json 付费 apiKey', async () => {
    const serviceRoot = makeTempDir('orca-muse-svc-')
    const sourceRoot = makeTempDir('orca-muse-src-')
    const sourceDataHome = join(sourceRoot, 'data')
    const sourceConfigMuse = join(sourceRoot, 'config', 'muse')
    mkdirSync(sourceConfigMuse, { recursive: true })
    writeFileSync(join(sourceConfigMuse, 'auth.json'), JSON.stringify({ accessToken: 'tok-a' }))
    writeFileSync(
      join(sourceConfigMuse, 'settings.json'),
      JSON.stringify({ theme: 'dark', apiKey: 'sk-paid-leak', paid_api_key: 'sk-paid-2' })
    )

    const service = new ManagedDataAccountService(serviceRoot)
    const state = await service.add('muse', sourceDataHome, 'Work Muse')
    expect(state.accounts).toHaveLength(1)
    expect(state.accounts[0]?.integrations).toEqual(['muse'])
    const accountId = state.accounts[0]?.id ?? ''
    expect(state.activeAccountId).toBe(accountId)

    const env = service.environmentForAccount('muse', accountId)
    expect(env.XDG_CONFIG_HOME).toBe(join(serviceRoot, 'muse', accountId, 'config'))
    expect(env.XDG_DATA_HOME).toBe(join(serviceRoot, 'muse', accountId, 'data'))
    expect(env.XDG_STATE_HOME).toBe(join(serviceRoot, 'muse', accountId, 'state'))

    const savedAuth = readFileSync(join(env.XDG_CONFIG_HOME, 'muse', 'auth.json'), 'utf8')
    expect(JSON.parse(savedAuth)).toEqual({ accessToken: 'tok-a' })

    const savedSettings = readFileSync(join(env.XDG_CONFIG_HOME, 'muse', 'settings.json'), 'utf8')
    expect(JSON.parse(savedSettings)).toEqual({ theme: 'dark' })

    if (process.platform !== 'win32') {
      const mode = statSync(join(env.XDG_CONFIG_HOME, 'muse', 'auth.json')).mode & 0o777
      expect(mode).toBe(0o600)
    }

    // 未配置第二个账号切换时绑定当前账号，切换账号后两份目录完全隔离。
    const sourceRootB = makeTempDir('orca-muse-src-b-')
    const sourceDataB = join(sourceRootB, 'data')
    mkdirSync(join(sourceDataB, 'muse'), { recursive: true })
    writeFileSync(
      join(sourceDataB, 'muse', 'credentials.json'),
      JSON.stringify({ accessToken: 'tok-b' })
    )
    const stateB = await service.add('muse', sourceDataB, 'Personal Muse')
    const idB = stateB.activeAccountId ?? ''
    expect(idB).not.toBe(accountId)

    const binding = museAcpAccountBinding(() => service, 'linux')
    const resolvedB = await binding.resolve({
      launchEnv: { HOME: '/Users/demo' },
      stateDirectory: serviceRoot
    })
    expect(resolvedB).toEqual({
      variable: 'XDG_CONFIG_HOME',
      path: join(serviceRoot, 'muse', idB, 'config')
    })
    const boundEnvB = binding.environment(resolvedB, {})
    expect(boundEnvB.XDG_CONFIG_HOME).toBe(join(serviceRoot, 'muse', idB, 'config'))
    expect(boundEnvB.XDG_DATA_HOME).toBe(join(serviceRoot, 'muse', idB, 'data'))
    expect(boundEnvB.XDG_STATE_HOME).toBe(join(serviceRoot, 'muse', idB, 'state'))
    expect(boundEnvB.ORCA_DATA_ACCOUNT_PROVIDER).toBe('muse')
  })

  it('拒绝 symlink 凭证文件或未保存有效凭证的目录并回滚目录', async () => {
    const serviceRoot = makeTempDir('orca-muse-svc-sym-')
    const sourceRoot = makeTempDir('orca-muse-src-sym-')
    const sourceDataMuse = join(sourceRoot, 'data', 'muse')
    mkdirSync(sourceDataMuse, { recursive: true })
    const externalFile = join(sourceRoot, 'secret.json')
    writeFileSync(externalFile, JSON.stringify({ accessToken: 'symlink-secret' }))
    symlinkSync(externalFile, join(sourceDataMuse, 'auth.json'))

    const service = new ManagedDataAccountService(serviceRoot)
    await expect(service.add('muse', join(sourceRoot, 'data'), 'Bad Symlink')).rejects.toThrow(
      /regular file/
    )
    expect(service.list('muse').accounts).toHaveLength(0)

    const emptyData = join(makeTempDir('orca-muse-empty-'), 'data')
    mkdirSync(join(emptyData, 'muse'), { recursive: true })
    await expect(service.add('muse', emptyData, 'Empty')).rejects.toThrow(/Muse login/)
  })
})
