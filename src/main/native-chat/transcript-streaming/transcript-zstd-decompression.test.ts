import { Readable } from 'node:stream'
import { zstdCompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  isDeterministicZstdDecodeError,
  isZstdTranscriptPath,
  MAX_ZSTD_TRANSCRIPT_DECOMPRESSED_BYTES,
  readZstdTranscriptSlice,
  ZstdTranscriptSizeLimitError,
  zstdTranscriptStream
} from './transcript-zstd-decompression'

describe('transcript-zstd-decompression', () => {
  it('识别 .zst 与 .zstd 压缩日志路径', () => {
    expect(isZstdTranscriptPath('/tmp/session.v4.jsonl.zst')).toBe(true)
    expect(isZstdTranscriptPath('/tmp/session.v4.jsonl.ZSTD')).toBe(true)
    expect(isZstdTranscriptPath('/tmp/session.v4.jsonl')).toBe(false)
    expect(MAX_ZSTD_TRANSCRIPT_DECOMPRESSED_BYTES).toBe(64 * 1024 * 1024)
  })

  it('正常解压多字节流并在超出解压上限时抛出 ZstdTranscriptSizeLimitError', async () => {
    const payload = Buffer.from('{"hello":"world"}\n'.repeat(20))
    const compressed = zstdCompressSync(payload)
    const decoded = await readZstdTranscriptSlice(
      zstdTranscriptStream(Readable.from([compressed]), 1024),
      1024
    )
    expect(decoded.toString('utf8')).toBe(payload.toString('utf8'))

    const limitedStream = zstdTranscriptStream(Readable.from([compressed]), 16)
    await expect(readZstdTranscriptSlice(limitedStream, 1024)).rejects.toBeInstanceOf(
      ZstdTranscriptSizeLimitError
    )
    expect(isDeterministicZstdDecodeError(new ZstdTranscriptSizeLimitError(16))).toBe(true)
  })
})
