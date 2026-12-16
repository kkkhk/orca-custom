import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  DOUBAO_AUTH_STATUS_MAX_OUTPUT_BYTES,
  DOUBAO_AUTH_STATUS_TIMEOUT_MS,
  probeDoubaoAuthStatus,
  type DoubaoAuthProcessSpec
} from './doubao-auth-status'

describe('probeDoubaoAuthStatus', () => {
  it('blocks unsupported platform/arch before spawning any process', async () => {
    const runCommand = vi.fn()
    const status = await probeDoubaoAuthStatus({
      platform: 'darwin',
      arch: 'x64',
      runCommand
    })
    expect(status).toEqual({
      status: 'probe-failed',
      kind: 'unsupported-platform',
      detail:
        'Doubao CLI is not supported on darwin-x64. Supported targets: win32-x64 / darwin-arm64 / linux-x64.'
    })
    expect(runCommand).not.toHaveBeenCalled()
  })

  it('returns authenticated and extracts account label after stripping ANSI codes', async () => {
    const seenSpecs: DoubaoAuthProcessSpec[] = []
    const status = await probeDoubaoAuthStatus({
      platform: 'darwin',
      arch: 'arm64',
      cwd: join('tmp', 'probe'),
      resolveCommand: () => join('opt', 'homebrew', 'bin', 'doubao'),
      runCommand: async (spec) => {
        seenSpecs.push(spec)
        return {
          code: 0,
          signal: null,
          stdout:
            '\u001b[32m✓ Authenticated\u001b[0m\n\u001b[1mAccount:\u001b[0m dev@example.com\n',
          stderr: '',
          timedOut: false
        }
      }
    })
    expect(status).toEqual({ status: 'authenticated', accountLabel: 'dev@example.com' })
    expect(seenSpecs).toHaveLength(1)
    expect(seenSpecs[0]).toMatchObject({
      program: join('opt', 'homebrew', 'bin', 'doubao'),
      args: ['auth', 'status', '--verify'],
      timeoutMs: DOUBAO_AUTH_STATUS_TIMEOUT_MS,
      maxOutputBytes: DOUBAO_AUTH_STATUS_MAX_OUTPUT_BYTES
    })
  })

  it('returns unauthenticated with doubao auth login guidance on non-zero auth failure', async () => {
    const status = await probeDoubaoAuthStatus({
      platform: 'linux',
      arch: 'x64',
      cwd: join('tmp', 'probe'),
      resolveCommand: () => 'doubao',
      runCommand: async () => ({
        code: 1,
        signal: null,
        stdout: '',
        stderr: '\u001b[31mToken expired or not logged in\u001b[0m\n',
        timedOut: false
      })
    })
    expect(status).toEqual({
      status: 'unauthenticated',
      detail: 'Token expired or not logged in Run `doubao auth login` to sign in.'
    })
  })

  it('returns timeout probe-failed without misclassifying as logged out', async () => {
    const status = await probeDoubaoAuthStatus({
      platform: 'win32',
      arch: 'x64',
      cwd: join('tmp', 'probe'),
      resolveCommand: () => 'doubao',
      runCommand: async () => ({
        code: null,
        signal: 'SIGTERM',
        stdout: '',
        stderr: '',
        timedOut: true
      })
    })
    expect(status).toEqual({
      status: 'probe-failed',
      kind: 'timeout',
      detail: `Doubao auth status check timed out after ${DOUBAO_AUTH_STATUS_TIMEOUT_MS}ms.`
    })
  })

  it('falls back to %APPDATA%\\npm\\doubao.cmd on Windows when PATH lookup returns null', async () => {
    const seenCommands: string[] = []
    const appData = join('C:', 'Users', 'dev', 'AppData', 'Roaming')
    const status = await probeDoubaoAuthStatus({
      platform: 'win32',
      arch: 'x64',
      homePath: join('C:', 'Users', 'dev'),
      env: { APPDATA: appData },
      cwd: join('tmp', 'probe'),
      resolveCommand: () => null,
      runCommand: async (spec) => {
        seenCommands.push(spec.program)
        return {
          code: 0,
          signal: null,
          stdout: 'Authenticated',
          stderr: '',
          timedOut: false
        }
      }
    })
    expect(status).toEqual({ status: 'authenticated' })
    expect(seenCommands).toEqual([join(appData, 'npm', 'doubao.cmd')])
  })

  it('returns probe-failed error when cancelled via AbortSignal', async () => {
    const controller = new AbortController()
    controller.abort()
    const runCommand = vi.fn()
    const status = await probeDoubaoAuthStatus({
      platform: 'win32',
      arch: 'x64',
      signal: controller.signal,
      runCommand
    })
    expect(status).toEqual({
      status: 'probe-failed',
      kind: 'error',
      detail: 'Doubao auth status probe was aborted.'
    })
    expect(runCommand).not.toHaveBeenCalled()
  })

  it('returns cli-missing when spawning fails with ENOENT', async () => {
    const status = await probeDoubaoAuthStatus({
      platform: 'linux',
      arch: 'x64',
      cwd: join('tmp', 'probe'),
      resolveCommand: () => 'doubao',
      runCommand: async () => {
        const err = new Error('spawn doubao ENOENT') as NodeJS.ErrnoException
        err.code = 'ENOENT'
        throw err
      }
    })
    expect(status).toEqual({
      status: 'probe-failed',
      kind: 'cli-missing',
      detail: 'Doubao CLI executable not found (doubao).'
    })
  })
})
