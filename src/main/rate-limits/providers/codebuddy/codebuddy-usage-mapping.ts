import * as z from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import type {
  ProviderRateLimits,
  RateLimitBucket,
  RateLimitWindow
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { CodeBuddyUsageRegion } from './codebuddy-usage-credentials'

const numericValueSchema = lazyZodSchema(() => z.union([z.number(), z.string()]))

const quotaWindowObjectSchema = lazyZodSchema(() =>
  z.looseObject({
    id: z.string().optional(),
    name: z.string().optional(),
    label: z.string().optional(),
    usedPercent: numericValueSchema.optional(),
    used_percent: numericValueSchema.optional(),
    usagePercent: numericValueSchema.optional(),
    used: numericValueSchema.optional(),
    limit: numericValueSchema.optional(),
    total: numericValueSchema.optional(),
    remaining: numericValueSchema.optional(),
    windowMinutes: numericValueSchema.optional(),
    window_minutes: numericValueSchema.optional(),
    resetsAt: numericValueSchema.nullable().optional(),
    resets_at: numericValueSchema.nullable().optional(),
    resetAt: numericValueSchema.nullable().optional(),
    resetDescription: z.string().nullable().optional()
  })
)

const codeBuddyQuotaPayloadSchema = lazyZodSchema(() =>
  z.looseObject({
    buckets: z.array(quotaWindowObjectSchema).optional(),
    limits: z.array(quotaWindowObjectSchema).optional(),
    quotas: z.array(quotaWindowObjectSchema).optional(),
    windows: z.array(quotaWindowObjectSchema).optional(),
    session: quotaWindowObjectSchema.nullable().optional(),
    daily: quotaWindowObjectSchema.nullable().optional(),
    weekly: quotaWindowObjectSchema.nullable().optional(),
    monthly: quotaWindowObjectSchema.nullable().optional(),
    data: z
      .looseObject({
        buckets: z.array(quotaWindowObjectSchema).optional(),
        limits: z.array(quotaWindowObjectSchema).optional(),
        quotas: z.array(quotaWindowObjectSchema).optional(),
        windows: z.array(quotaWindowObjectSchema).optional(),
        session: quotaWindowObjectSchema.nullable().optional(),
        daily: quotaWindowObjectSchema.nullable().optional(),
        weekly: quotaWindowObjectSchema.nullable().optional(),
        monthly: quotaWindowObjectSchema.nullable().optional()
      })
      .optional()
  })
)

type RawQuotaWindow = z.infer<typeof quotaWindowObjectSchema>

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10))
}

function parseResetsAt(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // 兼容秒级与毫秒级 Unix 时间戳
    return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw)
  }
  if (typeof raw === 'string' && raw.trim()) {
    const numeric = Number(raw.trim())
    if (Number.isFinite(numeric)) {
      return numeric < 1e12 ? Math.round(numeric * 1000) : Math.round(numeric)
    }
    const parsedMs = Date.parse(raw)
    return Number.isFinite(parsedMs) ? parsedMs : null
  }
  return null
}

function formatResetDescription(
  resetsAt: number | null,
  explicit: string | null | undefined
): string | null {
  if (typeof explicit === 'string' && explicit.trim()) {
    return explicit.trim()
  }
  if (resetsAt === null) {
    return null
  }
  try {
    return new Date(resetsAt).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  } catch {
    return null
  }
}

function mapRawWindowToBucket(
  raw: RawQuotaWindow,
  region: CodeBuddyUsageRegion,
  fallbackName: string,
  fallbackMinutes: number,
  index: number
): RateLimitBucket | null {
  const directPercent =
    toFiniteNumber(raw.usedPercent) ??
    toFiniteNumber(raw.used_percent) ??
    toFiniteNumber(raw.usagePercent)
  const used = toFiniteNumber(raw.used)
  const limit = toFiniteNumber(raw.limit) ?? toFiniteNumber(raw.total)
  const remaining = toFiniteNumber(raw.remaining)

  let usedPercent = directPercent
  if (usedPercent === null && used !== null && limit !== null && limit > 0) {
    usedPercent = (used / limit) * 100
  } else if (usedPercent === null && remaining !== null && limit !== null && limit > 0) {
    usedPercent = ((limit - remaining) / limit) * 100
  }
  if (usedPercent === null) {
    return null
  }

  const windowMinutes = Math.max(
    0,
    Math.round(
      toFiniteNumber(raw.windowMinutes) ?? toFiniteNumber(raw.window_minutes) ?? fallbackMinutes
    )
  )
  const resetsAt = parseResetsAt(raw.resetsAt ?? raw.resets_at ?? raw.resetAt)
  const name = raw.label?.trim() || raw.name?.trim() || fallbackName
  const group = region === 'global' ? 'CodeBuddy (Global)' : 'CodeBuddy (CN)'
  const id = `codebuddy-${region}-${raw.id?.trim() || String(index)}`

  return {
    id,
    name,
    group,
    usedPercent: clampPercent(usedPercent),
    windowMinutes,
    resetsAt,
    resetDescription: formatResetDescription(resetsAt, raw.resetDescription)
  }
}

function toRateLimitWindow(bucket: RateLimitBucket): RateLimitWindow {
  return {
    usedPercent: bucket.usedPercent,
    windowMinutes: bucket.windowMinutes,
    resetsAt: bucket.resetsAt,
    resetDescription: bucket.resetDescription
  }
}

export function mapCodeBuddyRegionBuckets(
  payload: unknown,
  region: CodeBuddyUsageRegion
): RateLimitBucket[] | null {
  const parsed = codeBuddyQuotaPayloadSchema.safeParse(payload)
  if (!parsed.success) {
    return null
  }
  const source = parsed.data.data ?? parsed.data
  const rawList = source.buckets ?? source.limits ?? source.quotas ?? source.windows
  const buckets: RateLimitBucket[] = []

  if (Array.isArray(rawList) && rawList.length > 0) {
    rawList.forEach((item, index) => {
      const mapped = mapRawWindowToBucket(item, region, `Quota ${index + 1}`, 300, index)
      if (mapped) {
        buckets.push(mapped)
      }
    })
  } else {
    const namedWindows: [RawQuotaWindow | null | undefined, string, number][] = [
      [source.session, '5h session', 300],
      [source.daily, 'Daily', 1_440],
      [source.weekly, 'Weekly', 10_080],
      [source.monthly, 'Monthly', 43_200]
    ]
    namedWindows.forEach(([entry, label, minutes], index) => {
      if (!entry) {
        return
      }
      const mapped = mapRawWindowToBucket(entry, region, label, minutes, index)
      if (mapped) {
        buckets.push(mapped)
      }
    })
  }

  return buckets.length > 0 ? buckets : null
}

export type CodeBuddyRegionFetchResult =
  | {
      readonly ok: true
      readonly region: CodeBuddyUsageRegion
      readonly buckets: readonly RateLimitBucket[]
      readonly authProvenance: string
    }
  | {
      readonly ok: false
      readonly region: CodeBuddyUsageRegion
      readonly status: 'unavailable' | 'error'
      readonly failureKind: 'stale-token' | 'rate-limited' | 'server' | 'network' | 'parse'
      readonly error: string
      readonly authProvenance: string
      readonly retryAtMs?: number | null
    }

export function mergeCodeBuddyRegionResults(
  results: readonly CodeBuddyRegionFetchResult[],
  nowMs = Date.now()
): ProviderRateLimits {
  const succeeded = results.filter(
    (entry): entry is Extract<CodeBuddyRegionFetchResult, { ok: true }> => entry.ok
  )
  const failed = results.filter(
    (entry): entry is Extract<CodeBuddyRegionFetchResult, { ok: false }> => !entry.ok
  )

  if (succeeded.length > 0) {
    const buckets = [
      ...succeeded.filter((entry) => entry.region === 'global').flatMap((entry) => entry.buckets),
      ...succeeded.filter((entry) => entry.region === 'cn').flatMap((entry) => entry.buckets)
    ]
    const sessionBucket = buckets.find(
      (bucket) => bucket.windowMinutes > 0 && bucket.windowMinutes <= 1_440
    )
    const weeklyBucket = buckets.find((bucket) => bucket.windowMinutes > 1_440)
    const primaryBucket = sessionBucket ?? buckets[0] ?? null
    const authProvenance = succeeded.map((entry) => entry.authProvenance).join('|')
    const partialError = failed.length > 0 ? failed.map((entry) => entry.error).join('; ') : null

    return {
      provider: 'codebuddy',
      session: primaryBucket ? toRateLimitWindow(primaryBucket) : null,
      weekly: weeklyBucket ? toRateLimitWindow(weeklyBucket) : null,
      buckets,
      updatedAt: nowMs,
      error: partialError,
      status: 'ok',
      usageMetadata: {
        source: 'web',
        lastSuccessfulSource: 'web',
        authProvenance
      }
    }
  }

  if (failed.length === 0) {
    return {
      provider: 'codebuddy',
      session: null,
      weekly: null,
      updatedAt: nowMs,
      error: 'CodeBuddy credentials are not configured',
      status: 'unavailable',
      usageMetadata: { source: 'web', failureKind: 'missing-credentials' }
    }
  }

  const stale = failed.find((entry) => entry.failureKind === 'stale-token')
  if (stale) {
    return {
      provider: 'codebuddy',
      session: null,
      weekly: null,
      updatedAt: nowMs,
      error: stale.error,
      status: 'unavailable',
      usageMetadata: {
        source: 'web',
        failureKind: 'stale-token',
        authProvenance: stale.authProvenance
      }
    }
  }

  const firstFailure = failed[0]!
  return {
    provider: 'codebuddy',
    session: null,
    weekly: null,
    updatedAt: nowMs,
    error: failed.map((entry) => entry.error).join('; '),
    status: firstFailure.status,
    usageMetadata: {
      source: 'web',
      failureKind: firstFailure.failureKind,
      authProvenance: failed.map((entry) => entry.authProvenance).join('|'),
      ...(firstFailure.retryAtMs != null ? { retryAtMs: firstFailure.retryAtMs } : {})
    }
  }
}
