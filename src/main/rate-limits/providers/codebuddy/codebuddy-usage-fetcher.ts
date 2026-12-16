import { abortSignalWithTimeout } from '../../../lib/abort-signal-with-timeout'
import { cancelUnreadResponseBody } from '../../../lib/unread-response-body'
import { getMainHttpClient, type MainHttpClient } from '../../../network/http-client'
import { readFetchResponseJsonWithinLimit } from '../../../../shared/network/fetch-response-body'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { parseUsageRetryAfterMs } from '../usage-retry-after'
import {
  readCodeBuddyUsageCredentials,
  type CodeBuddyCredentialDiscoveryOptions,
  type CodeBuddyReadOnlyCredential
} from './codebuddy-usage-credentials'
import {
  mapCodeBuddyRegionBuckets,
  mergeCodeBuddyRegionResults,
  type CodeBuddyRegionFetchResult
} from './codebuddy-usage-mapping'

const API_TIMEOUT_MS = 15_000
const MAX_RESPONSE_JSON_BYTES = 64 * 1024

export function redactCredential(text: string, token: string): string {
  return token ? text.replaceAll(token, '[redacted]') : text
}

async function fetchSingleRegionUsage(
  cred: CodeBuddyReadOnlyCredential,
  httpClient: Pick<MainHttpClient, 'fetch'>,
  callerSignal?: AbortSignal
): Promise<CodeBuddyRegionFetchResult> {
  const signal = abortSignalWithTimeout(callerSignal, API_TIMEOUT_MS)
  const regionLabel = cred.region === 'global' ? 'Global' : 'CN'
  let response: Response
  try {
    response = await httpClient.fetch(cred.quotaUrl, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${cred.accessToken}`,
        Accept: 'application/json'
      },
      signal
    })
  } catch (error) {
    const rawMsg =
      error instanceof Error ? error.message : `CodeBuddy (${regionLabel}) quota request failed`
    return {
      ok: false,
      region: cred.region,
      status: 'error',
      failureKind: 'network',
      error: redactCredential(rawMsg, cred.accessToken),
      authProvenance: cred.authProvenance
    }
  }

  if (!response.ok) {
    const retryAfterMs =
      response.status === 429 || response.status >= 500
        ? parseUsageRetryAfterMs(response.headers.get('Retry-After'))
        : null
    await cancelUnreadResponseBody(response)
    // 401/403 严格按只读原则返回 stale-token，绝不发起 refresh_token 写回磁盘
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        region: cred.region,
        status: 'unavailable',
        failureKind: 'stale-token',
        error: `CodeBuddy (${regionLabel}) session expired (${response.status}); sign in via codebuddy CLI`,
        authProvenance: cred.authProvenance
      }
    }
    const retryAtMs = retryAfterMs !== null ? Date.now() + retryAfterMs : null
    return {
      ok: false,
      region: cred.region,
      status: 'error',
      failureKind: response.status === 429 ? 'rate-limited' : 'server',
      error: `CodeBuddy (${regionLabel}) quota request failed (${response.status})`,
      authProvenance: cred.authProvenance,
      retryAtMs
    }
  }

  let payload: unknown
  try {
    payload = await readFetchResponseJsonWithinLimit(response, MAX_RESPONSE_JSON_BYTES)
  } catch (error) {
    const rawMsg =
      error instanceof Error ? error.message : `Could not parse CodeBuddy (${regionLabel}) quota`
    return {
      ok: false,
      region: cred.region,
      status: 'error',
      failureKind: error instanceof SyntaxError ? 'parse' : 'network',
      error: redactCredential(rawMsg, cred.accessToken),
      authProvenance: cred.authProvenance
    }
  }

  const buckets = mapCodeBuddyRegionBuckets(payload, cred.region)
  if (!buckets) {
    return {
      ok: false,
      region: cred.region,
      status: 'error',
      failureKind: 'parse',
      error: `CodeBuddy (${regionLabel}) quota response contained no usable windows`,
      authProvenance: cred.authProvenance
    }
  }

  return {
    ok: true,
    region: cred.region,
    buckets,
    authProvenance: cred.authProvenance
  }
}

export async function fetchCodeBuddyRateLimits(
  options: CodeBuddyCredentialDiscoveryOptions & {
    signal?: AbortSignal
    httpClient?: Pick<MainHttpClient, 'fetch'>
  } = {}
): Promise<ProviderRateLimits> {
  const credentials = await readCodeBuddyUsageCredentials(options)
  if (credentials.length === 0) {
    return mergeCodeBuddyRegionResults([])
  }
  const httpClient = options.httpClient ?? getMainHttpClient()
  const rawResults = await Promise.all(
    credentials.map((cred) => fetchSingleRegionUsage(cred, httpClient, options.signal))
  )

  // 拉取完成后二次只读校验凭证指纹，若中途用户切换了账号则丢弃过期读数
  const currentCredentials = await readCodeBuddyUsageCredentials(options)
  const currentByRegion = new Map(
    currentCredentials.map((cred) => [cred.region, cred.authProvenance])
  )
  const verifiedResults = rawResults.filter(
    (result) => currentByRegion.get(result.region) === result.authProvenance
  )
  return mergeCodeBuddyRegionResults(verifiedResults)
}
