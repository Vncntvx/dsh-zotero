import { useCallback, useRef, useState } from 'react'
import { ZOTERO_CHILD_PAGE_ROWS } from '../../../constants.ts'
import { pageOffsetOf } from './library-model.ts'
import { laneFailureOf } from './library-errors.ts'
import type { ChildKind, ChildLoadState, LibraryFeedFace } from './library-feed-types.ts'
import type { LibraryItemState } from './library-model.ts'

export function useLibraryChildFeed(
  face: LibraryFeedFace,
  selectedRef: string | undefined,
  inspectorTicketOf: () => number,
  setInspector: (
    update: (state: LibraryItemState | undefined) => LibraryItemState | undefined,
  ) => void,
  detail?: Extract<LibraryItemState, { phase: 'ready' }>['detail'],
) {
  const [childStates, setChildStates] = useState<Partial<Record<ChildKind, ChildLoadState>>>({})
  const childOffsets = useRef<Partial<Record<ChildKind, number>>>({})
  const childSeq = useRef<Partial<Record<ChildKind, number>>>({})
  /** The in-flight read per kind: a newer page for the same kind supersedes it. */
  const childAborts = useRef<Partial<Record<ChildKind, AbortController>>>({})

  const reset = useCallback((): void => {
    childOffsets.current = {}
    for (const kind of ['notes', 'attachments', 'annotations'] as const) {
      childSeq.current[kind] = (childSeq.current[kind] ?? 0) + 1
      childAborts.current[kind]?.abort()
      delete childAborts.current[kind]
    }
    setChildStates({})
  }, [])

  const pageChild = useCallback(
    (kind: ChildKind, nextOffset: number): void => {
      if (selectedRef === undefined) return
      const parentTicket = inspectorTicketOf()
      const ticket = (childSeq.current[kind] ?? 0) + 1
      childSeq.current[kind] = ticket
      const offset = pageOffsetOf(nextOffset)
      childOffsets.current[kind] = offset
      // One read per kind: paging again abandons the previous page on the host.
      childAborts.current[kind]?.abort()
      const controller = new AbortController()
      childAborts.current[kind] = controller
      setChildStates((states) => ({ ...states, [kind]: { phase: 'loading' } }))
      const current = () =>
        parentTicket === inspectorTicketOf() && childSeq.current[kind] === ticket
      const parent = detail?.ref === selectedRef ? detail : undefined
      const request = (parentProof: string | undefined) =>
        face.childPage(
          {
            ref: selectedRef,
            kind,
            offset,
            limit: ZOTERO_CHILD_PAGE_ROWS,
            ...(parentProof === undefined ? {} : { parentProof }),
          },
          controller.signal,
        )
      const run = async (): Promise<void> => {
        let result = await request(parent?.parentProof)
        // A stale proof means the parent changed after it was minted: re-read
        // the parent once, keep the fresh proof on the open detail, and retry.
        if (
          !result.ok &&
          result.error.code === 'zotero/item-stale' &&
          face.readItem !== undefined
        ) {
          const fresh = await face.readItem(selectedRef, controller.signal)
          if (controller.signal.aborted || !current()) return
          if (!fresh.ok) {
            setChildStates((states) => ({
              ...states,
              [kind]: { phase: 'error', message: fresh.error.message },
            }))
            return
          }
          setInspector((state) =>
            state?.phase === 'ready' && state.detail.ref === selectedRef
              ? { phase: 'ready', detail: { ...state.detail, ...fresh.value } }
              : state,
          )
          result = await request(fresh.value.parentProof)
        }
        if (controller.signal.aborted || !current()) return
        if (!result.ok) {
          setChildStates((states) => ({
            ...states,
            [kind]: {
              phase: 'error',
              message:
                result.error.code === 'zotero/item-stale'
                  ? 'libraryErrorStale'
                  : result.error.message,
            },
          }))
          return
        }
        if (result.value.kind !== kind) {
          setChildStates((states) => ({
            ...states,
            [kind]: { phase: 'error', message: 'libraryErrorChildKind' },
          }))
          return
        }
        setInspector((state) =>
          state?.phase === 'ready'
            ? { phase: 'ready', detail: { ...state.detail, [kind]: result.value.page } }
            : state,
        )
        setChildStates((states) => ({ ...states, [kind]: undefined }))
      }
      void run().catch((error: unknown) => {
        if (current())
          setChildStates((states) => ({
            ...states,
            [kind]: { phase: 'error', message: laneFailureOf(error) },
          }))
      })
    },
    [detail, face, inspectorTicketOf, selectedRef, setInspector],
  )

  const childOffsetOf = useCallback((kind: ChildKind) => childOffsets.current[kind] ?? 0, [])
  return {
    childStates,
    childOffsetOf,
    pageChild,
    reset,
  }
}
