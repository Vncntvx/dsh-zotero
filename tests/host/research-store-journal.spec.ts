import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { expect, it } from 'vitest'
import { ResearchStore } from '../../src/research-store.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { stableJson } from '../../src/stable-json.js'

const scope = 'workspace'
const scopeId = 'journal-fixture'
const artifactId = 'artifact'
const revision = 'a'.repeat(64)
const digest = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const contentHash = (value: unknown) => createHash('sha256').update(stableJson(value)).digest('hex')

function commit(): ResearchCommit {
  return {
    version: 2,
    artifactId,
    kind: 'EvidenceSet',
    revision,
    parents: [],
    inputs: [],
    stage: 'research',
    status: 'complete',
    gaps: [],
    changes: [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: 'evidence' } } }],
  }
}

function storage(tables: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {}) {
  const rows = new Map(
    Object.entries(tables).map(([name, records]) => [name, new Map(Object.entries(records))]),
  )
  const domain = {
    global: { get: () => ({ resetComplete: true }) },
    table(name: string) {
      const table = rows.get(name) ?? new Map<string, unknown>()
      rows.set(name, table)
      return {
        get: (id: string) => table.get(id),
        keys: () => table.keys(),
        entries: () => table.entries(),
        put: async (id: string, value: unknown) => void table.set(id, value),
        deleteMany: async (ids: readonly string[]) => {
          for (const id of ids) table.delete(id)
        },
      }
    },
    close: async () => {},
  }
  const context = {
    get: (name: string) => (name === 'storageDomain' ? { open: async () => domain } : undefined),
  } as unknown as Context
  return { store: new ResearchStore(context), rows }
}

function scopeRow(revision = 1) {
  return { version: 1, scope, scopeId, nextSeq: 1, revision, artifactCount: 0 }
}

function pendingRow(mutationId: string, pageCount: number) {
  return {
    version: 1,
    mutationId,
    scope,
    scopeId,
    pageCount,
    nextScope: scopeRow(2),
  }
}

function journalPageRows(mutationId: string, pages: readonly (readonly unknown[])[]) {
  return Object.fromEntries(
    pages.map((writes, page) => [
      digest(scope, scopeId, 'journal', mutationId, String(page)),
      { version: 1, mutationId, page, writes },
    ]),
  )
}

function recordKey(tag: string) {
  return digest(scope, scopeId, 'commit', `${artifactId}:${tag}`)
}

function recordWrite(tag: string) {
  const value = commit()
  return {
    table: 'records',
    key: recordKey(tag),
    value: {
      version: 1,
      scope,
      scopeId,
      kind: 'commit',
      id: `${artifactId}:${tag}`,
      originSessionId: 'session',
      seq: 0,
      hash: contentHash(value),
      value,
    },
  }
}

it('discards a journal index and its pages when no mutation is pending', async () => {
  const { store, rows } = storage({
    scopes: { [digest(scope, scopeId, 'scope')]: scopeRow() },
    journal_index: {
      [digest(scope, scopeId, 'journal-index')]: {
        version: 1,
        scope,
        scopeId,
        mutationId: 'orphan',
        pageCount: 2,
      },
    },
    journal_pages: journalPageRows('orphan', [
      [recordWrite('orphan-a')],
      [recordWrite('orphan-b')],
    ]),
  })

  await expect(store.revision(scope, scopeId)).resolves.toBe(1)
  expect(rows.get('journal_pages')?.size).toBe(0)
  expect(rows.get('journal_index')?.size).toBe(0)
  await store.close()
})

it('rejects a journal index whose stored identity disagrees with its key', async () => {
  const { store } = storage({
    scopes: { [digest(scope, scopeId, 'scope')]: scopeRow() },
    journal_index: {
      [digest(scope, scopeId, 'journal-index')]: {
        version: 1,
        scope: 'other-workspace',
        scopeId,
        mutationId: 'foreign',
        pageCount: 0,
      },
    },
  })

  await expect(store.revision(scope, scopeId)).rejects.toThrow('identity is invalid')
  await store.close()
})

it('replays a pending mutation and clears its journal and index', async () => {
  const { store, rows } = storage({
    scopes: { [digest(scope, scopeId, 'scope')]: scopeRow() },
    pending: { [digest(scope, scopeId, 'pending')]: pendingRow('replayed', 2) },
    journal_index: {
      [digest(scope, scopeId, 'journal-index')]: {
        version: 1,
        scope,
        scopeId,
        mutationId: 'replayed',
        pageCount: 2,
      },
    },
    journal_pages: journalPageRows('replayed', [[recordWrite('first')], [recordWrite('second')]]),
  })

  await expect(store.revision(scope, scopeId)).resolves.toBe(2)
  expect(rows.get('pending')?.size).toBe(0)
  expect(rows.get('journal_pages')?.size).toBe(0)
  expect(rows.get('journal_index')?.size).toBe(0)
  expect(rows.get('records')?.size).toBe(2)
  await store.close()
})

it('clears a stale journal index whose mutation disagrees with the pending one', async () => {
  const { store, rows } = storage({
    scopes: { [digest(scope, scopeId, 'scope')]: scopeRow() },
    pending: { [digest(scope, scopeId, 'pending')]: pendingRow('applied', 1) },
    journal_index: {
      [digest(scope, scopeId, 'journal-index')]: {
        version: 1,
        scope,
        scopeId,
        mutationId: 'stale',
        pageCount: 1,
      },
    },
    journal_pages: {
      ...journalPageRows('applied', [[recordWrite('applied')]]),
      ...journalPageRows('stale', [[recordWrite('stale')]]),
    },
  })

  await expect(store.revision(scope, scopeId)).resolves.toBe(2)
  expect(rows.get('pending')?.size).toBe(0)
  expect(rows.get('journal_pages')?.size).toBe(0)
  expect(rows.get('journal_index')?.size).toBe(0)
  expect(rows.get('records')?.has(recordKey('applied'))).toBe(true)
  expect(rows.get('records')?.has(recordKey('stale'))).toBe(false)
  await store.close()
})

it('keeps the journal index until every pending page can be replayed', async () => {
  const rows: Record<string, Record<string, unknown>> = {
    scopes: { [digest(scope, scopeId, 'scope')]: scopeRow() },
    pending: { [digest(scope, scopeId, 'pending')]: pendingRow('retried', 2) },
    journal_index: {
      [digest(scope, scopeId, 'journal-index')]: {
        version: 1,
        scope,
        scopeId,
        mutationId: 'retried',
        pageCount: 2,
      },
    },
    journal_pages: journalPageRows('retried', [[recordWrite('first')]]),
  }
  const { store, rows: table } = storage(rows)

  await expect(store.revision(scope, scopeId)).rejects.toThrow('mutation journal is incomplete')
  expect(table.get('journal_index')?.size).toBe(1)
  expect(table.get('journal_pages')?.size).toBe(1)

  table.get('journal_pages')!.set(digest(scope, scopeId, 'journal', 'retried', '1'), {
    version: 1,
    mutationId: 'retried',
    page: 1,
    writes: [recordWrite('second')],
  })
  await expect(store.revision(scope, scopeId)).resolves.toBe(2)
  expect(table.get('pending')?.size).toBe(0)
  expect(table.get('journal_pages')?.size).toBe(0)
  expect(table.get('journal_index')?.size).toBe(0)
  await store.close()
})
