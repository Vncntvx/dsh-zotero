/** Pure connection, projection-gate, search-label and filter-line projections. */
import { describe, expect, it } from 'vitest'
import {
  connectionDiagnosisOf,
  projectionGateOf,
} from '../../../src/client/components/workspace/connection.ts'
import {
  filterLineOf,
  modeLabelOf,
  scopeLabelOf,
} from '../../../src/client/components/workspace/source-labels.ts'
import { mockT } from '../helpers/mock-translate.ts'

describe('connectionDiagnosisOf', () => {
  it('covers connected, loading, denied, remote and unavailable diagnoses', () => {
    expect(connectionDiagnosisOf({ kind: 'loading' }, mockT)).toBe('')
    expect(
      connectionDiagnosisOf({ kind: 'connected', data: {} as never, checkedAt: '' }, mockT),
    ).toBe('')
    expect(connectionDiagnosisOf({ kind: 'no-access' }, mockT)).toBe(mockT('remoteAccessDenied'))
    expect(
      connectionDiagnosisOf({ kind: 'remote-error', message: 'ZOTERO_NOT_RUNNING' }, mockT),
    ).toBeTruthy()
    expect(
      connectionDiagnosisOf(
        { kind: 'unavailable', data: { diagnosis: 'ZOTERO_NOT_RUNNING' } as never, checkedAt: '' },
        mockT,
      ),
    ).toBeTruthy()
    expect(
      connectionDiagnosisOf({ kind: 'unavailable', data: {} as never, checkedAt: '' }, mockT),
    ).toBe(mockT('diagnosisUnknown'))
  })
})

describe('projectionGateOf', () => {
  const base = {
    hasProjected: false,
    canStatus: true,
    hasStatus: true,
    hasProbeError: false,
    t: mockT,
  }
  it('reports failed projections, ready workspaces, unavailable status and syncing/loading states', () => {
    expect(
      projectionGateOf({ ...base, projection: { state: 'failed', code: 'E1' } as never }),
    ).toContain('E1')
    expect(projectionGateOf({ ...base, hasProjected: true, projection: undefined })).toBeUndefined()
    expect(projectionGateOf({ ...base, projection: { state: 'not-composed' } as never })).toBe(
      mockT('sourceProjectionStatusUnavailable'),
    )
    expect(projectionGateOf({ ...base, canStatus: false, projection: undefined })).toBe(
      mockT('sourceProjectionStatusUnavailable'),
    )
    expect(projectionGateOf({ ...base, hasStatus: false, projection: undefined })).toBe(
      mockT('sourceProjectionStatusUnavailable'),
    )
    expect(projectionGateOf({ ...base, hasProbeError: true, projection: undefined })).toBe(
      mockT('sourceProjectionStatusUnavailable'),
    )
    expect(projectionGateOf({ ...base, projection: { state: 'ready' } as never })).toBe(
      mockT('sourceProjectionSyncing'),
    )
    expect(projectionGateOf({ ...base, projection: { state: 'loading' } as never })).toBe(
      mockT('sourceProjectionLoading'),
    )
  })
})

describe('source labels', () => {
  it('labels modes, scopes and joined filters with fallbacks', () => {
    expect(modeLabelOf('everything', mockT)).toBe(mockT('modeEverything'))
    expect(modeLabelOf('metadata', mockT)).toBe(mockT('modeMetadata'))
    expect(scopeLabelOf({ kind: 'library' }, mockT)).toBe(mockT('overviewScopeLibrary'))
    expect(scopeLabelOf({ kind: 'publications' }, mockT)).toBe(mockT('overviewScopePublications'))
    expect(scopeLabelOf({ kind: 'collection', name: 'C' }, mockT)).toBe('C')
    expect(scopeLabelOf({ kind: 'collection', ref: 'R' }, mockT)).toBe('R')
    expect(scopeLabelOf({ kind: 'collection' }, mockT)).toBe(mockT('overviewScopeCollection'))
    expect(scopeLabelOf({ kind: 'savedSearch', name: 'S' }, mockT)).toBe('S')
    expect(scopeLabelOf({ kind: 'savedSearch' }, mockT)).toBe(mockT('overviewScopeSavedSearch'))
    expect(filterLineOf([], [])).toBe('')
    expect(filterLineOf(['book'], ['tag'])).toBe('book · tag')
  })
})
