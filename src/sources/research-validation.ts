import type { ResearchIndex } from './research-index.js'
import type { ResearchRow, ResearchSubmission } from './research-model.js'

type Gate =
  | 'manifest'
  | 'candidates'
  | 'screen'
  | 'extraction'
  | 'compare'
  | 'draft'
  | 'audit'
  | 'response'
  | 'verification'
const decisions = new Set<unknown>(['include', 'exclude', 'pending', 'duplicate'])
const missing = new Set<unknown>(['not-reported', 'unavailable', 'not-applicable'])
const present = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== ''
const textual = new Set(['abstract', 'annotation', 'fulltext'])

export function validateResearchRows(
  value: ResearchSubmission,
  rows: ReadonlyMap<string, ResearchRow>,
  index: ResearchIndex,
  gate?: Gate,
): string | undefined {
  if (
    gate === 'verification' &&
    value.status === 'complete' &&
    [...rows.values()].some(
      ({ fields }) =>
        !present(fields['scope']) ||
        !present(fields['prediction']) ||
        !present(fields['alternative']) ||
        !present(fields['falsifier']) ||
        !present(fields['verificationDesign']),
    )
  )
    return 'A complete research proposal requires scope, prediction, alternative, falsifier and verificationDesign for every hypothesis.'
  const protocolId = value.stage.slice(0, value.stage.lastIndexOf('/'))
  const protocol = value.inputs.find(({ artifactId }) => artifactId === protocolId)
  const protocolRows = protocol && index.get(protocol.artifactId, protocol.revision)?.rows
  const upstream = (stage: string) =>
    value.inputs.flatMap((input) => {
      const snapshot = index.get(input.artifactId, input.revision)
      if (snapshot?.commit.stage !== `${protocolId}/${stage}`) return []
      return [...snapshot.rows].filter(([id]) => !input.rowIds || input.rowIds.includes(id))
    })
  const expected = new Set<string>()
  const seen = new Set<string>()
  if (gate === 'screen') {
    if (!present(protocolRows?.get('protocol')?.fields['eligibility']))
      return 'Define eligibility in the protocol before screening.'
    // Screening qualifies the whole candidate set, so a narrowed input fails.
    const candidate = value.inputs.find(
      (input) =>
        index.get(input.artifactId, input.revision)?.commit.stage ===
        `${protocol?.artifactId}/candidates`,
    )
    if (candidate?.rowIds) return 'Screening requires the whole candidate set.'
    for (const [id] of upstream('candidates')) expected.add(id)
  }
  if (gate === 'extraction') {
    if (
      value.status === 'complete' &&
      value.inputs.some(
        (input) =>
          input.rowIds &&
          index.get(input.artifactId, input.revision)?.commit.stage === `${protocolId}/screen`,
      )
    )
      return 'Complete extraction requires the whole screening revision.'
    const requiredFields = protocolRows?.get('protocol')?.fields['extractionFields']
    if (!Array.isArray(requiredFields) || !requiredFields.length || !requiredFields.every(present))
      return 'Define extractionFields in the protocol before extracting data.'
    for (const [, row] of upstream('screen'))
      if (row.fields['decision'] === 'include' && present(row.fields['inputId']))
        for (const field of requiredFields)
          expected.add(JSON.stringify([row.fields['inputId'], field]))
  }
  if (gate === 'draft') {
    for (const [, row] of [...upstream('compare'), ...upstream('claims')])
      if (present(row.fields['claimId'])) expected.add(row.fields['claimId'])
  }
  if (gate === 'audit') {
    if (
      value.status === 'complete' &&
      value.inputs.some((input) => {
        const stage = index.get(input.artifactId, input.revision)?.commit.stage
        return input.rowIds && (stage === `${protocolId}/write` || stage === `${protocolId}/draft`)
      })
    )
      return 'Complete citation audit requires the whole draft revision.'
    for (const [, row] of [...upstream('write'), ...upstream('draft')])
      for (const claim of Array.isArray(row.fields['claimIds']) ? row.fields['claimIds'] : [])
        if (present(claim)) expected.add(claim)
  }
  if (gate === 'response') {
    for (const [, row] of protocolRows ?? [])
      if (present(row.fields['issueId'])) expected.add(row.fields['issueId'])
  }
  const sourceRows = [...upstream('search'), ...upstream('landscape')]
  const calls = new Set(sourceRows.map(([, row]) => row.fields['callId']))
  const observations = (row: ResearchRow) =>
    (row.sources ?? []).flatMap(({ sourceId }) => {
      const source = index.source(sourceId, index.originSessionId(value.artifactId))
      return source ? [source] : []
    })
  const use = (id: unknown, allowRepeat = false) => {
    if (!present(id) || !expected.has(id) || (!allowRepeat && seen.has(id))) return false
    seen.add(id)
    return true
  }
  for (const [id, row] of rows) {
    const { fields, origin } = row
    if (
      (origin === 'author-report' || origin === 'author-interpretation') &&
      !observations(row).some(({ kind, text }) => text && textual.has(kind))
    )
      return `Author attribution in row ${id} requires an observed abstract, annotation or full-text passage.`
    if (origin === 'import') {
      if (
        !present(fields['originalArtifactId']) ||
        !present(fields['originalRevision']) ||
        !/^[0-9a-f]{64}$/i.test(fields['originalRevision']) ||
        !present(fields['originalRowId'])
      )
        return `Imported row ${id} requires explicit original artifact, revision and row coordinates.`
      if (
        value.status === 'complete' &&
        !observations(row).some(
          (source) =>
            present(fields['ref']) &&
            source.ref === fields['ref'] &&
            (source.identityStatus !== 'title-only' || (source.text && textual.has(source.kind))),
        )
      )
        return `Imported row ${id} awaits local verification.`
    }
    if (
      value.kind === 'SearchManifest' &&
      (gate === 'manifest' || value.stage === 'zotero-targeted-search')
    ) {
      const attempt = present(fields['callId']) ? index.searches.get(fields['callId']) : undefined
      if (
        !attempt ||
        !present(fields['query']) ||
        !present(fields['database']) ||
        !present(fields['coverage']) ||
        (attempt.query !== undefined && attempt.query !== fields['query']) ||
        (attempt.failed
          ? fields['coverage'] !== 'failed' || fields['returned'] != null
          : attempt.returned !== undefined && attempt.returned !== fields['returned'])
      )
        return `Search manifest row ${id} must match an observed search attempt and its coverage.`
    }
    if (
      gate === 'candidates' &&
      (!present(fields['ref']) ||
        (!observations(row).some(({ ref, callId }) => ref === fields['ref'] && calls.has(callId)) &&
          origin !== 'user'))
    )
      return `Candidate ${id} requires its observed ref or user-supplied corpus provenance.`
    if (gate === 'screen') {
      const decision = fields['decision']
      if (
        !use(fields['inputId']) ||
        !decisions.has(decision) ||
        !present(fields['reason']) ||
        fields['ruleRevision'] !== protocol?.revision ||
        (decision === 'pending' && value.status === 'complete')
      )
        return `Screening row ${id} requires a unique candidate, current rule revision, decision and reason.`
      if (
        decision === 'duplicate' &&
        (!present(fields['duplicateOf']) ||
          fields['duplicateOf'] === fields['inputId'] ||
          ![...rows.values()].some(
            ({ fields: other }) =>
              other['inputId'] === fields['duplicateOf'] && other['decision'] !== 'duplicate',
          ))
      )
        return `Screening row ${id} requires a different, canonical candidate for the duplicate.`
    }
    if (gate === 'extraction' || value.stage === 'zotero-data-extraction') {
      const state = fields['availability']
      if (
        !present(fields['field']) ||
        (gate === 'extraction' && !use(JSON.stringify([fields['inputId'], fields['field']]))) ||
        !(
          (missing.has(state) && fields['value'] == null) ||
          (state === 'reported' &&
            fields['value'] != null &&
            (origin === 'user' ||
              observations(row).some(
                (source) =>
                  source.text &&
                  textual.has(source.kind) &&
                  (!fields['ref'] || fields['ref'] === source.ref),
              )))
        )
      ) {
        return `Extraction row ${id} requires a requested field, an observed value or an explicit missing-value state.`
      }
      if (
        fields['normalizedValue'] != null &&
        (!present(fields['conversion']) || !present(fields['unit']))
      )
        return `Extraction row ${id} requires the raw unit and conversion rule.`
    }
    if (gate === 'compare') {
      const comparison = fields['comparability']
      if (
        !present(fields['claimId']) ||
        !present(fields['endpoint']) ||
        !['comparable', 'separate', 'insufficient'].includes(String(comparison)) ||
        (comparison === 'comparable' ? !present(fields['group']) : !present(fields['limitations']))
      )
        return `Comparison row ${id} requires a claim, endpoint and documented comparability.`
    }
    if (
      gate === 'draft' &&
      (!present(fields['section']) ||
        !Array.isArray(fields['claimIds']) ||
        !fields['claimIds'].length ||
        fields['claimIds'].some((claim) => !use(claim, true)))
    )
      return `Draft row ${id} requires a section and claims from the input map.`
    if (
      gate === 'audit' &&
      (!use(fields['subjectId']) ||
        !['supported', 'partial', 'unsupported', 'unverified'].includes(
          String(fields['verdict']),
        ) ||
        !present(fields['reason']) ||
        (fields['verdict'] === 'supported' &&
          !observations(row).some(({ text, kind }) => text && textual.has(kind))))
    )
      return `Audit row ${id} requires a known claim, verdict, reason and observed evidence for support.`
    if (gate === 'response' && (!use(fields['issueId']) || !present(row.text)))
      return `Response row ${id} requires a current issue ID and response text.`
  }
  if (
    gate === 'screen' ||
    (value.status === 'complete' &&
      (gate === 'extraction' || gate === 'audit' || gate === 'response'))
  ) {
    const firstMissing = [...expected].find((id) => !seen.has(id))
    if (firstMissing !== undefined)
      return `Missing output for ${firstMissing}. Record an explicit pending or missing-value row where applicable.`
  }
  if (gate === 'compare') {
    const groups = new Map<unknown, unknown>()
    for (const { fields } of rows.values()) {
      if (fields['comparability'] !== 'comparable') continue
      const group = fields['group']
      const endpoint = fields['endpoint']
      if (groups.has(group) && groups.get(group) !== endpoint)
        return 'Comparison groups cannot mix endpoints.'
      groups.set(group, endpoint)
    }
  }
  return undefined
}
