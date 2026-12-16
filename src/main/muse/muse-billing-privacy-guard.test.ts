import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MUSE_MODE_POLICY,
  normalizeMuseModePolicy
} from '../../shared/agent-accounts/muse/muse-mode-policy'
import {
  assertNoSilentContributorSwitch,
  evaluateMuseQuotaError,
  resolveMuseContributorArgs,
  scrubMuseImplicitPaidApiEnv,
  stripPaidApiKeyFromMuseSettings,
  verifyMuseModeBeforeLaunch
} from './muse-billing-privacy-guard'

describe('muse-billing-privacy-guard (privacy & paid API fallback guardrails)', () => {
  it('blocks silent launch and forbids silent Contributor Mode when confirmedPrivacyMode is null', () => {
    expect(DEFAULT_MUSE_MODE_POLICY).toEqual({
      confirmedPrivacyMode: null,
      allowPaidApiFallback: false
    })

    const guardNull = verifyMuseModeBeforeLaunch(null)
    expect(guardNull).toEqual(
      expect.objectContaining({
        ok: false,
        code: 'muse_privacy_mode_unconfirmed'
      })
    )
    expect(resolveMuseContributorArgs(null)).toEqual([])
    expect(() =>
      assertNoSilentContributorSwitch(DEFAULT_MUSE_MODE_POLICY, ['acp', '--contributor-mode', 'on'])
    ).toThrow(/Forbidden silent switch/i)
  })

  it('passes explicit --contributor-mode off in standard mode and forbids silent switch to on', () => {
    const standardGuard = verifyMuseModeBeforeLaunch({
      confirmedPrivacyMode: 'standard',
      allowPaidApiFallback: false
    })
    expect(standardGuard).toEqual({
      ok: true,
      privacyMode: 'standard',
      cliArgs: ['--contributor-mode', 'off'],
      allowPaidApiFallback: false
    })
    expect(() =>
      assertNoSilentContributorSwitch(
        { confirmedPrivacyMode: 'standard', allowPaidApiFallback: false },
        ['acp', '--contributor-mode', 'on']
      )
    ).toThrow(/Forbidden silent switch/i)

    const contributorGuard = verifyMuseModeBeforeLaunch({
      confirmedPrivacyMode: 'contributor',
      allowPaidApiFallback: false
    })
    expect(contributorGuard).toEqual({
      ok: true,
      privacyMode: 'contributor',
      cliArgs: ['--contributor-mode', 'on'],
      allowPaidApiFallback: false
    })
  })

  it('strips implicit paid API keys case-insensitively on win32 and posix when allowPaidApiFallback is false', () => {
    const winEnv: Record<string, string> = {
      PATH: 'C:\\Windows\\System32',
      MUSE_API_KEY: 'sk-muse-secret',
      muse_api_key: 'sk-lower-secret',
      Meta_Api_Key: 'sk-meta-secret',
      LLAMA_API_KEY: 'sk-llama',
      OPENAI_API_KEY: 'sk-openai',
      ANTHROPIC_API_KEY: 'sk-anthropic'
    }
    const removed = scrubMuseImplicitPaidApiEnv(
      winEnv,
      { muse_api_key: 'inherited-secret', OTHER: 'ok' },
      false,
      'win32'
    )

    expect(winEnv.MUSE_API_KEY).toBeUndefined()
    expect(winEnv.muse_api_key).toBeUndefined()
    expect(winEnv.Meta_Api_Key).toBeUndefined()
    expect(winEnv.LLAMA_API_KEY).toBeUndefined()
    expect(winEnv.OPENAI_API_KEY).toBeUndefined()
    expect(winEnv.ANTHROPIC_API_KEY).toBeUndefined()
    expect(winEnv.PATH).toBe('C:\\Windows\\System32')
    expect(removed).toEqual(
      expect.arrayContaining(['MUSE_API_KEY', 'muse_api_key', 'Meta_Api_Key', 'LLAMA_API_KEY'])
    )

    const strippedJson = stripPaidApiKeyFromMuseSettings(
      JSON.stringify({ model: 'muse-1', apiKey: 'sk-paid', paid_api_key: 'sk-paid-2' }),
      false
    )
    expect(JSON.parse(strippedJson)).toEqual({ model: 'muse-1' })
  })

  it('never falls back to paid API on quota exhaustion unless explicitly authorized', () => {
    const locked = evaluateMuseQuotaError({
      statusCode: 429,
      errorCode: 'allowance_exhausted',
      allowPaidApiFallback: false
    })
    expect(locked).toEqual(
      expect.objectContaining({
        action: 'abort',
        allowPaidApiRetry: false,
        reasonCode: 'paid_api_fallback_locked'
      })
    )

    const authorized = evaluateMuseQuotaError({
      statusCode: 429,
      errorCode: 'allowance_exhausted',
      allowPaidApiFallback: true
    })
    expect(authorized).toEqual(
      expect.objectContaining({
        action: 'allow-explicit-fallback',
        allowPaidApiRetry: true
      })
    )
    expect(
      normalizeMuseModePolicy({ confirmedPrivacyMode: 'unexpected', allowPaidApiFallback: 'yes' })
    ).toEqual({
      confirmedPrivacyMode: null,
      allowPaidApiFallback: false
    })
  })
})
