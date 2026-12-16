import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchCodeBuddyRateLimits } from './codebuddy-usage-fetcher'

const tempDirs: string[] = []

async function createTempRoot(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'orca-codebuddy-usage-'))
  tempDirs.push(dir)
  return dir
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('CodeBuddy read-only dual-region usage fetcher', () => {
  it('merges Global and CN buckets while keeping credential files strictly read-only', async () => {
    const home = await createTempRoot()
    const globalDir = join(home, '.codebuddy')
    const cnDir = join(home, '.codebuddy-cn')
    await mkdir(globalDir, { recursive: true })
    await mkdir(cnDir, { recursive: true })

    const globalAuthPath = join(globalDir, 'auth.json')
    const cnAuthPath = join(cnDir, 'auth.json')
    const globalToken = 'cb-global-secret-token-123'
    const cnToken = 'cb-cn-secret-token-456'

    await writeFile(globalAuthPath, JSON.stringify({ accessToken: globalToken }))
    await writeFile(cnAuthPath, JSON.stringify({ access_token: cnToken }))

    const [globalBeforeBytes, cnBeforeBytes, globalBeforeStat, cnBeforeStat] = await Promise.all([
      readFile(globalAuthPath),
      readFile(cnAuthPath),
      stat(globalAuthPath),
      stat(cnAuthPath)
    ])

    const result = await fetchCodeBuddyRateLimits({
      homeDir: home,
      env: {},
      httpClient: {
        fetch: async (url, init) => {
          const authHeader = new Headers(init?.headers).get('Authorization')
          if (url.startsWith('https://www.codebuddy.ai/')) {
            expect(authHeader).toBe(`Bearer ${globalToken}`)
            return new Response(
              JSON.stringify({
                buckets: [{ id: '5h', name: '5h Session', usedPercent: 25, windowMinutes: 300 }]
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          }
          expect(url.startsWith('https://www.codebuddy.cn/')).toBe(true)
          expect(authHeader).toBe(`Bearer ${cnToken}`)
          return new Response(
            JSON.stringify({
              weekly: { used: 40, limit: 100, windowMinutes: 10_080 }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        }
      }
    })

    expect(result.status).toBe('ok')
    expect(result.buckets).toEqual([
      expect.objectContaining({
        id: 'codebuddy-global-5h',
        group: 'CodeBuddy (Global)',
        usedPercent: 25
      }),
      expect.objectContaining({
        id: 'codebuddy-cn-2',
        group: 'CodeBuddy (CN)',
        usedPercent: 40
      })
    ])

    const [globalAfterBytes, cnAfterBytes, globalAfterStat, cnAfterStat] = await Promise.all([
      readFile(globalAuthPath),
      readFile(cnAuthPath),
      stat(globalAuthPath),
      stat(cnAuthPath)
    ])
    expect(sha256Hex(globalAfterBytes)).toBe(sha256Hex(globalBeforeBytes))
    expect(sha256Hex(cnAfterBytes)).toBe(sha256Hex(cnBeforeBytes))
    expect(globalAfterStat.mtimeMs).toBe(globalBeforeStat.mtimeMs)
    expect(cnAfterStat.mtimeMs).toBe(cnBeforeStat.mtimeMs)
  })

  it('never refreshes on 401/403, honors 429 Retry-After, redacts tokens, and preserves mtimeMs', async () => {
    const home = await createTempRoot()
    const cnDir = join(home, '.codebuddy-cn')
    await mkdir(cnDir, { recursive: true })
    const cnAuthPath = join(cnDir, 'auth.json')
    const secretToken = 'super-secret-cb-token-xyz'
    await writeFile(cnAuthPath, JSON.stringify({ accessToken: secretToken }))

    const beforeBytes = await readFile(cnAuthPath)
    const beforeStat = await stat(cnAuthPath)

    // 401 过期不刷新、不写盘
    const staleResult = await fetchCodeBuddyRateLimits({
      homeDir: home,
      env: {},
      httpClient: {
        fetch: async () => new Response('unauthorized', { status: 401 })
      }
    })
    expect(staleResult.status).toBe('unavailable')
    expect(staleResult.usageMetadata?.failureKind).toBe('stale-token')

    // 429 Retry-After
    const rateLimited = await fetchCodeBuddyRateLimits({
      homeDir: home,
      env: {},
      httpClient: {
        fetch: async () =>
          new Response('rate limited', { status: 429, headers: { 'Retry-After': '120' } })
      }
    })
    expect(rateLimited.status).toBe('error')
    expect(rateLimited.usageMetadata?.failureKind).toBe('rate-limited')
    expect(rateLimited.usageMetadata?.retryAtMs).toBeGreaterThan(Date.now() + 60_000)

    // 500 服务端错误
    const serverError = await fetchCodeBuddyRateLimits({
      homeDir: home,
      env: {},
      httpClient: {
        fetch: async () => new Response('oops', { status: 500 })
      }
    })
    expect(serverError.status).toBe('error')
    expect(serverError.usageMetadata?.failureKind).toBe('server')

    // 网络异常中回显 Token 必须 100% 脱敏
    const networkError = await fetchCodeBuddyRateLimits({
      homeDir: home,
      env: {},
      httpClient: {
        fetch: async () => {
          throw new Error(`request failed with Bearer ${secretToken}`)
        }
      }
    })
    expect(networkError.status).toBe('error')
    expect(networkError.error).not.toContain(secretToken)
    expect(networkError.error).toContain('[redacted]')

    const afterBytes = await readFile(cnAuthPath)
    const afterStat = await stat(cnAuthPath)
    expect(sha256Hex(afterBytes)).toBe(sha256Hex(beforeBytes))
    expect(afterStat.mtimeMs).toBe(beforeStat.mtimeMs)
  })

  it('rejects symlinked credential files and discards stale readings if account switches mid-flight', async () => {
    const home = await createTempRoot()
    const outsideSecret = join(home, 'outside.json')
    await writeFile(outsideSecret, JSON.stringify({ accessToken: 'symlink-secret' }))

    const globalDir = join(home, '.codebuddy')
    await mkdir(globalDir, { recursive: true })
    await symlink(outsideSecret, join(globalDir, 'auth.json'))

    // 符号链接被拒绝，应视作未配置
    const symlinkResult = await fetchCodeBuddyRateLimits({
      homeDir: home,
      env: {},
      httpClient: {
        fetch: async () => new Response('{}', { status: 200 })
      }
    })
    expect(symlinkResult.status).toBe('unavailable')
    expect(symlinkResult.usageMetadata?.failureKind).toBe('missing-credentials')

    // 测试拉取中途切换账号导致 authProvenance 变化时丢弃过期读数
    const cnDir = join(home, '.codebuddy-cn')
    await mkdir(cnDir, { recursive: true })
    const cnAuthPath = join(cnDir, 'auth.json')
    await writeFile(cnAuthPath, JSON.stringify({ accessToken: 'token-account-A' }))

    const switchedResult = await fetchCodeBuddyRateLimits({
      homeDir: home,
      env: {},
      httpClient: {
        fetch: async () => {
          await writeFile(cnAuthPath, JSON.stringify({ accessToken: 'token-account-B' }))
          return new Response(
            JSON.stringify({
              buckets: [{ name: '5h Session', usedPercent: 10, windowMinutes: 300 }]
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        }
      }
    })
    expect(switchedResult.status).toBe('unavailable')
    expect(switchedResult.usageMetadata?.failureKind).toBe('missing-credentials')
  })
})
