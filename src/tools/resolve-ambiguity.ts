import type { Context } from '@deepseek-ai/cordis'
import { type InferArgs } from '@deepseek-ai/dsh-tools'
import { deepEqualJson, snapshotJsonValue } from '@deepseek-ai/dsh-util-values'
import type { NamedAmbiguityTarget, NamedCandidate, PdfCandidate } from '../ambiguity.js'
import { defineZoteroTool } from '../define-tool.js'
import { normalizeDoiForAlignment } from '../export-mapping.js'
import {
  invalidArgs,
  isNotFoundError,
  ZoteroError,
  ZOTERO_NO_ATTACHMENT,
  ZOTERO_SERVER_MISMATCH,
  ZOTERO_SOURCE_PAGE_STALE,
} from '../errors.js'
import { type LocalApiProvider } from '../local/provider.js'
import { referenceCandidateOf, validateReferenceInputs } from '../local/match-references-domain.js'
import { describeConditions } from '../normalize-saved-search.js'
import { parseSupportedRef, PERSONAL_LIBRARY } from '../refs.js'
import { boundedPresentationMeta } from '../presentation-meta.js'
import type { ToolWrapper } from '../result-delivery.js'
import type { ZoteroService } from '../service.js'
import type {
  ZoteroMatchReferenceCandidate,
  ZoteroMatchReferenceInput,
  ZoteroMatchReferenceResult,
} from '../types.js'
import {
  createQuestionRunner,
  QUESTION_PAGE_SIZE,
  type Ask,
  type Choice,
} from './ambiguity-questions.js'
import { describeReferenceCandidate, REFERENCE_INPUTS_PARAM } from './match-references.js'
import { LIBRARY_SCHEMA, parseLibrary } from './validate.js'

export const RESOLVE_AMBIGUITY = 'zotero_resolve_ambiguity'

const PARAMETERS = {
  kind: {
    type: 'string',
    enum: ['collection', 'savedSearch', 'pdfAttachment', 'references'],
    required: true,
  },
  name: { type: 'string', description: 'Collection or saved-search name.' },
  library: LIBRARY_SCHEMA,
  parentRef: { type: 'string', description: 'Parent item ref for pdfAttachment.' },
  purpose: { type: 'string', description: 'Optional reason to choose a particular PDF version.' },
  references: REFERENCE_INPUTS_PARAM,
} as const

type Args = InferArgs<typeof PARAMETERS>
type DecisionRow = {
  status: 'selected' | 'notFound' | 'needsEvidence' | 'skipped' | 'cancelled' | 'stale'
  inputId?: string
  ref?: string
  reason?: string
  selection?: 'unique' | 'user'
  matchStatus?: ZoteroMatchReferenceResult['status']
  confidence?: ZoteroMatchReferenceCandidate['confidence']
  issues?: NonNullable<ZoteroMatchReferenceResult['issues']>
  citationKey?: { source: 'native' | 'extra'; value: string; native: string; extra: string }
}

const OUTPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kind: PARAMETERS.kind,
    items: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: {
            type: 'string',
            required: true,
            enum: ['selected', 'notFound', 'needsEvidence', 'skipped', 'cancelled', 'stale'],
          },
          inputId: { type: 'string' },
          ref: { type: 'string' },
          reason: { type: 'string' },
          selection: { type: 'string', enum: ['unique', 'user'] },
          matchStatus: { type: 'string', enum: ['matched', 'ambiguous', 'notFound', 'conflict'] },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          issues: {
            type: 'array',
            items: {
              type: 'string',
              enum: ['tied', 'lowConfidence', 'incompleteSearch', 'citationKeyConflict'],
            },
          },
          citationKey: {
            type: 'object',
            additionalProperties: false,
            properties: {
              source: { type: 'string', enum: ['native', 'extra'], required: true },
              value: { type: 'string', required: true },
              native: { type: 'string', required: true },
              extra: { type: 'string', required: true },
            },
          },
        },
      },
    },
  },
} as const

const STALE = {
  status: 'stale',
  reason: 'The selected candidate changed. Discover it again before using it.',
} as const

function sameFacts(left: unknown, right: unknown): boolean {
  return deepEqualJson(snapshotJsonValue(left), snapshotJsonValue(right))
}

async function verify(operation: () => Promise<boolean>): Promise<boolean> {
  try {
    return await operation()
  } catch (error) {
    if (
      isNotFoundError(error) ||
      (error instanceof ZoteroError &&
        (error.code === ZOTERO_SERVER_MISMATCH ||
          error.code === ZOTERO_SOURCE_PAGE_STALE ||
          error.code === ZOTERO_NO_ATTACHMENT))
    )
      return false
    throw error
  }
}

async function resolveNamed(
  provider: LocalApiProvider,
  target: NamedAmbiguityTarget,
  ask: Ask,
  signal: AbortSignal,
): Promise<DecisionRow> {
  const candidates = await provider.namedCandidates(target, signal)
  if (candidates.length === 0)
    return { status: 'notFound', reason: 'No name matches in the requested library.' }
  const choices: Choice<NamedCandidate>[] = candidates.map((candidate) => ({
    title: candidate.path?.join(' / ') ?? candidate.name,
    description: [
      candidate.ref,
      candidate.reason,
      candidate.conditions && describeConditions(candidate.conditions),
    ]
      .filter(Boolean)
      .join('\n'),
    value: candidate,
  }))
  const choice =
    candidates.length === 1
      ? { kind: 'choice' as const, value: candidates[0]! }
      : (
          await ask([
            {
              title: `Which ${target.kind === 'collection' ? 'collection' : 'saved search'} named “${target.name}” should be used?`,
              choices,
            },
          ])
        )[0]!
  if (choice.kind === 'skipped' || choice.kind === 'cancelled') return { status: choice.kind }
  if (choice.kind !== 'choice') return { status: 'needsEvidence' }
  const selected = choice.value
  if (selected.reason !== undefined) return { status: 'needsEvidence', reason: selected.reason }
  if (candidates.length > 1 && parseSupportedRef(selected.ref).serverId === undefined)
    return {
      status: 'needsEvidence',
      reason: 'Zotero did not identify the serving database during discovery.',
    }
  if (
    candidates.length > 1 &&
    !(await verify(async () => {
      const current = await provider.namedCandidates(target, signal)
      return sameFacts(
        selected,
        current.find((candidate) => candidate.ref === selected.ref),
      )
    }))
  )
    return STALE
  return {
    status: 'selected',
    selection: candidates.length === 1 ? 'unique' : 'user',
    ref: selected.ref,
  }
}

function describePdf(candidate: PdfCandidate): string {
  return [
    candidate.ref,
    candidate.filename,
    candidate.pages === undefined ? undefined : `${candidate.pages} pages`,
    candidate.bytes === undefined ? undefined : `${candidate.bytes} bytes`,
    `Zotero full-text index: ${candidate.index}${candidate.indexReason ? ` (${candidate.indexReason})` : ''}`,
    candidate.artifactId === undefined ? undefined : 'A committed local parse matches this file.',
    candidate.metadataReason,
  ]
    .filter(Boolean)
    .join('\n')
}

async function resolvePdf(
  provider: LocalApiProvider,
  parent: string,
  purpose: string | undefined,
  ask: Ask,
  signal: AbortSignal,
): Promise<DecisionRow> {
  const candidates = await provider.pdfCandidates(parent, signal)
  if (candidates.length === 0)
    return { status: 'notFound', reason: 'This item has no PDF attachment.' }
  const choice =
    candidates.length === 1
      ? { kind: 'choice' as const, value: candidates[0]! }
      : (
          await ask([
            {
              title: `Which PDF attached to ${parent} should be used?${purpose ? ` ${purpose}` : ''}`,
              choices: candidates.map((value) => ({
                title: value.title,
                description: describePdf(value),
                value,
              })),
            },
          ])
        )[0]!
  if (choice.kind === 'skipped' || choice.kind === 'cancelled') return { status: choice.kind }
  if (choice.kind !== 'choice') return { status: 'needsEvidence' }
  const selected = choice.value
  if (
    candidates.length > 1 &&
    (parseSupportedRef(selected.ref).serverId === undefined ||
      selected.source === 'unavailable' ||
      (selected.source === 'file' && selected.fingerprint === undefined))
  )
    return {
      status: 'needsEvidence',
      reason:
        selected.metadataReason ??
        'The attachment identity cannot be verified across the selection wait.',
    }
  if (
    candidates.length > 1 &&
    !(await verify(async () => {
      const [current] = await provider.pdfCandidates(parent, signal, selected.ref)
      return sameFacts(selected, current)
    }))
  )
    return STALE
  return {
    status: 'selected',
    selection: candidates.length === 1 ? 'unique' : 'user',
    ref: selected.ref,
  }
}

function refineReference(
  input: ZoteroMatchReferenceInput,
  text: string,
): ZoteroMatchReferenceInput {
  const invalid = (): never =>
    invalidArgs(
      'Refinement needs one DOI:, Title:, Authors:, Year: or Venue: field per line. Enter a changed fingerprint, not an item ref.',
    )
  if (text.length > 4096) invalid()
  const result = { ...input }
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/u).filter((line) => line.trim())) {
    const [, key = '', value = ''] =
      /^(DOI|Title|Authors|Year|Venue):\s*(\S.*?)\s*$/iu.exec(line.trim()) ?? []
    const field = key.toLowerCase()
    if (!field || seen.has(field) || /zotero:\/\//iu.test(value)) invalid()
    seen.add(field)
    switch (field) {
      case 'doi':
        if (!normalizeDoiForAlignment(value)) invalid()
        result.doi = value
        break
      case 'title':
        result.title = value
        break
      case 'authors':
        result.authors = value
          .split(';')
          .map((author) => author.trim())
          .filter(Boolean)
        if (!result.authors.length) invalid()
        break
      case 'year':
        if (!/^\d{4}$/u.test(value)) invalid()
        result.year = Number(value)
        break
      case 'venue':
        result.venue = value
        break
    }
  }
  if (sameFacts(input, result)) invalid()
  validateReferenceInputs([result])
  return result
}

type ReferenceChoice = { candidate: ZoteroMatchReferenceCandidate; keySource?: 'native' | 'extra' }

function referenceChoices(result: ZoteroMatchReferenceResult): Choice<ReferenceChoice>[] {
  return (result.candidates ?? []).flatMap((candidate) => {
    const description = describeReferenceCandidate(candidate)
    const conflict = candidate.citationKeyConflict
    if (conflict === undefined)
      return [{ title: candidate.title, description, value: { candidate } }]
    return (['native', 'extra'] as const).map((keySource) => ({
      title: `${candidate.title} — use ${keySource} key ${conflict[keySource]}`,
      description,
      value: { candidate, keySource },
    }))
  })
}

async function resolveReferences(
  provider: LocalApiProvider,
  references: readonly ZoteroMatchReferenceInput[],
  ask: Ask,
  signal: AbortSignal,
): Promise<DecisionRow[]> {
  const initial = await provider.matchReferences({ references: [...references] }, signal, true)
  const rows = new Map<string, DecisionRow>()
  const inputs = new Map(references.map((input) => [input.inputId.trim(), input]))
  let pending = initial.items
  while (pending.length > 0) {
    const batch = pending.slice(0, QUESTION_PAGE_SIZE)
    pending = pending.slice(QUESTION_PAGE_SIZE)
    const questions = batch.filter((item) => item.status !== 'matched')
    for (const item of batch) {
      if (item.status === 'matched' && item.selected)
        rows.set(item.inputId, {
          inputId: item.inputId,
          matchStatus: item.status,
          status: 'selected',
          selection: 'unique',
          ref: item.selected.ref,
          confidence: item.selected.confidence,
        })
    }
    if (questions.length === 0) continue
    const answers = await ask(
      questions.map((item) => {
        const input = inputs.get(item.inputId)!
        return {
          title: `Review ${item.inputId}${input.title ? ` — ${input.title}` : ''}${item.bibKey ? ` (input citekey ${item.bibKey})` : ''}: ${item.issues?.join(', ') ?? item.status}.`,
          choices: referenceChoices(item),
          allowRefinement: item.status !== 'conflict',
        }
      }),
    )
    const refinements: ZoteroMatchReferenceInput[] = []
    for (const [index, item] of questions.entries()) {
      const answer = answers[index]!
      const base = {
        inputId: item.inputId,
        matchStatus: item.status,
        ...(item.issues && { issues: item.issues }),
      }
      if (answer.kind === 'refine') {
        const input = refineReference(inputs.get(item.inputId)!, answer.text)
        inputs.set(item.inputId, input)
        refinements.push(input)
      } else if (answer.kind === 'choice') {
        const { candidate, keySource } = answer.value
        const conflict = candidate.citationKeyConflict
        const ref = candidate.ref
        if (parseSupportedRef(ref).serverId === undefined)
          rows.set(item.inputId, {
            ...base,
            status: 'needsEvidence',
            reason: 'Zotero did not identify the serving database during discovery.',
          })
        else if (
          !(await verify(async () => {
            const current = await provider.referenceSelection(ref, signal)
            return (
              current !== undefined &&
              sameFacts(
                candidate,
                referenceCandidateOf(current, candidate.matchMethod, candidate.confidence),
              )
            )
          }))
        )
          rows.set(item.inputId, { ...base, ...STALE })
        else
          rows.set(item.inputId, {
            ...base,
            status: 'selected',
            selection: 'user',
            ref,
            confidence: candidate.confidence,
            ...(keySource && conflict
              ? { citationKey: { ...conflict, source: keySource, value: conflict[keySource] } }
              : {}),
          })
      } else {
        rows.set(item.inputId, {
          ...base,
          status:
            answer.kind === 'skipped' && item.status === 'notFound' ? 'notFound' : answer.kind,
          ...(item.reason && { reason: item.reason }),
        })
      }
    }
    if (refinements.length > 0)
      pending.unshift(
        ...(await provider.matchReferences({ references: refinements }, signal, true)).items,
      )
    if (answers.some(({ kind }) => kind === 'cancelled')) {
      for (const item of pending)
        rows.set(
          item.inputId,
          item.selected && item.status === 'matched'
            ? {
                inputId: item.inputId,
                matchStatus: item.status,
                status: 'selected',
                selection: 'unique',
                ref: item.selected.ref,
                confidence: item.selected.confidence,
              }
            : { inputId: item.inputId, matchStatus: item.status, status: 'cancelled' },
        )
      break
    }
  }
  return references.map(({ inputId }) => rows.get(inputId.trim())!)
}

function operationOf(
  args: Args,
): (provider: LocalApiProvider, ask: Ask, signal: AbortSignal) => Promise<DecisionRow[]> {
  const { kind, name, library, parentRef, purpose, references } = args
  switch (kind) {
    case 'collection':
    case 'savedSearch': {
      if (
        !name?.trim() ||
        parentRef !== undefined ||
        purpose !== undefined ||
        references !== undefined
      )
        invalidArgs('Provide a name and optional library for a collection or saved search.')
      const target = { kind, name: name.trim(), library: parseLibrary(library) ?? PERSONAL_LIBRARY }
      return async (provider, ask, signal) => [await resolveNamed(provider, target, ask, signal)]
    }
    case 'pdfAttachment':
      if (
        !parentRef ||
        name !== undefined ||
        library !== undefined ||
        references !== undefined ||
        (purpose?.length ?? 0) > 512
      )
        invalidArgs(
          'Provide parentRef and optionally a purpose up to 512 characters for PDF selection.',
        )
      parseSupportedRef(parentRef, ['item'])
      return async (provider, ask, signal) => [
        await resolvePdf(provider, parentRef, purpose, ask, signal),
      ]
    case 'references':
      if (
        !references ||
        name !== undefined ||
        library !== undefined ||
        parentRef !== undefined ||
        purpose !== undefined
      )
        invalidArgs('Provide references only for reference selection.')
      validateReferenceInputs(references)
      return (provider, ask, signal) => resolveReferences(provider, references, ask, signal)
  }
}

export function registerResolveAmbiguityTool(
  ctx: Context,
  service: ZoteroService,
  wrap: ToolWrapper,
): () => void {
  const runner = createQuestionRunner(ctx)
  const unregister = ctx.tools.register(
    wrap(
      defineZoteroTool({
        name: RESOLVE_AMBIGUITY,
        description:
          'Use when a Zotero collection, saved search, reference identity, citation key or PDF source needs a human choice. Returns an exact ref for the chosen object. This tool does not write, approve, or read a selected document.',
        parameters: PARAMETERS,
        output: {
          schema: OUTPUT,
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
          presentationMeta: (_args, value) =>
            boundedPresentationMeta({ kind: value.kind, items: value.items }, ['items']),
        },
        async execute(args, exec) {
          const operation = operationOf(args)
          return runner.run(exec, async (ask, signal) => {
            const provider = service.ambiguityProvider()
            const items = await operation(provider, ask, signal)
            signal.throwIfAborted()
            return {
              kind: args.kind,
              items:
                service.ambiguityProvider() === provider
                  ? items
                  : items.map((item) =>
                      item.status === 'selected'
                        ? {
                            ...STALE,
                            ...(item.inputId === undefined ? {} : { inputId: item.inputId }),
                          }
                        : item,
                    ),
            }
          })
        },
      }),
    ),
  )
  return () => {
    runner.dispose()
    unregister()
  }
}
