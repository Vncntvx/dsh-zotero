/**
 * Every stable domain code crosses the gateway as its own declared wire
 * reason, with the exact code carried in typed details. The collapsed
 * `zotero/domain` carrier is gone, so this table is the contract a client
 * branches on.
 */
import { describe, expect, it } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import {
  ZOTERO_ERROR_CODES,
  ZOTERO_REMOTE_REASON,
  ZoteroError,
  ZoteroWriteCommitUnknownError,
  zoteroRemoteError,
} from '../../src/errors.js'

/** Apply the shared typed conversion used by the Remote binding. */
async function boundary<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    const remote = zoteroRemoteError(error)
    if (remote !== undefined) throw remote
    throw error
  }
}

async function remoteFailureOf(call: () => Promise<unknown>): Promise<RemoteError> {
  const failure = await boundary(call).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(RemoteError)
  return failure as RemoteError
}

describe('Remote boundary wire reasons', () => {
  it('declares a reason for every stable code', () => {
    for (const code of ZOTERO_ERROR_CODES) {
      expect(ZOTERO_REMOTE_REASON[code], code).toBeTypeOf('string')
    }
  })

  it.each(ZOTERO_ERROR_CODES)('maps %s to its declared reason', async (code) => {
    const failure = await remoteFailureOf(async () => {
      throw new ZoteroError('domain failure', code)
    })
    expect(failure.code).toBe(ZOTERO_REMOTE_REASON[code])
    expect(failure.code).not.toBe('zotero/domain')
    expect(failure.details).toEqual({ code })
    expect(failure.cause).toBeInstanceOf(ZoteroError)
    expect(failure.message).toBe('domain failure')
  })

  it('keeps a commit-unknown failure addressable by its stable code', async () => {
    const failure = await remoteFailureOf(async () => {
      throw new ZoteroWriteCommitUnknownError('commit state unknown', 'ZOTERO_WRITE_CONFLICT')
    })
    expect(failure.code).toBe('zotero/write')
    expect(failure.details).toEqual({ code: 'ZOTERO_WRITE_CONFLICT' })
  })

  it('preserves a non-domain commit identity instead of relabeling it', async () => {
    const original = new ZoteroWriteCommitUnknownError('commit state unknown', 'TOOL_ABORTED')
    const failure = await boundary(async () => {
      throw original
    }).catch((error: unknown) => error)
    expect(failure).toBe(original)
    expect((failure as Error & { code: string }).code).toBe('TOOL_ABORTED')
  })

  it('lets a non-domain failure through unchanged', async () => {
    const original = new Error('not a domain failure')
    const failure = await boundary(async () => {
      throw original
    }).catch((error: unknown) => error)
    expect(failure).toBe(original)
  })
})
