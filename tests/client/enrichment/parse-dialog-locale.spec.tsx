// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ParseDocumentDialog } from '../../../src/client/enrichment/ParseDocumentDialog.tsx'
import { parseEn, parseZh } from '../../../src/client/enrichment/parse-locales.ts'
import { en, zh } from '../../../src/client/locales.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'
import {
  observable,
  PARSE_JOB,
  PARSE_SELECTION,
  PARSE_SESSION,
  parseCapabilities,
  parseJob,
  parseJobs,
  parseRemote,
} from '../helpers/parse-ports.ts'

afterEach(cleanup)

const phases = [
  ['acquiring', 'parseReadingPdf'],
  ['uploading', 'parseUploadingPdf'],
  ['waiting', 'parseMineruRunning'],
  ['downloading', 'parseDownloadingResult'],
  ['validating', 'parseValidatingResult'],
  ['writing', 'parseSavingResult'],
] as const

it.each(phases)('renders the %s receipt phase using the active language', async (phase, key) => {
  const remote = parseRemote({
    documentParseReceipt: async () => ({
      ok: true,
      value: {
        kind: 'pending',
        jobId: PARSE_JOB,
        generation: 'generation-1',
        phase,
      },
    }),
  })
  const { state, jobs } = parseJobs()
  const capabilities = observable(parseCapabilities())
  const dialog = (copy: typeof en | typeof zh) => (
    <ParseDocumentDialog
      open
      selection={PARSE_SELECTION}
      remote={remote}
      jobs={jobs}
      capabilities={capabilities}
      onClose={() => {}}
      t={makeTranslate(copy)}
    />
  )
  const view = render(dialog(en))
  await act(async () => {})
  fireEvent.click(screen.getByRole('button', { name: parseEn.parseConfirm }))
  await act(async () => {})
  act(() =>
    state.publish({
      rows: { [PARSE_SESSION]: [parseJob({ progress: `host phase ${phase}` })] },
      observed: {},
    }),
  )
  await screen.findByText(parseEn[key])
  expect(screen.getByRole('status').textContent).toBe(parseEn[key])
  view.rerender(dialog(zh))
  expect(screen.getByRole('status').textContent).toBe(parseZh[key])
  expect(remote.startDocumentParse).toHaveBeenCalledTimes(1)
})

it('translates the active receipt on the same open dialog without restarting or reading', async () => {
  let waiting = false
  const remote = parseRemote({
    documentParseReceipt: async () => ({
      ok: true,
      value: {
        kind: 'pending',
        jobId: PARSE_JOB,
        generation: 'generation-1',
        ...(waiting ? { phase: 'waiting' } : {}),
      },
    }),
  })
  const { state, jobs } = parseJobs()
  const capabilities = observable(parseCapabilities())
  const onClose = () => {}
  const dialog = (copy: typeof en | typeof zh) => (
    <ParseDocumentDialog
      open
      selection={PARSE_SELECTION}
      remote={remote}
      jobs={jobs}
      capabilities={capabilities}
      onClose={onClose}
      t={makeTranslate(copy)}
    />
  )
  const view = render(dialog(en))
  await act(async () => {})
  fireEvent.click(screen.getByRole('button', { name: parseEn.parseConfirm }))
  await act(async () => {})
  waiting = true
  act(() =>
    state.publish({
      rows: { [PARSE_SESSION]: [parseJob({ progress: 'Opaque host status' })] },
      observed: {},
    }),
  )
  await screen.findByText(parseEn.parseMineruRunning)
  expect(screen.getByRole('status').textContent).toBe(parseEn.parseMineruRunning)
  const receiptCalls = remote.documentParseReceipt.mock.calls.length
  view.rerender(dialog(zh))
  expect(screen.getByRole('dialog', { name: parseZh.parseTitle })).toBeDefined()
  expect(screen.getByRole('status').textContent).toBe(parseZh.parseMineruRunning)
  view.rerender(dialog(en))
  expect(screen.getByRole('status').textContent).toBe(parseEn.parseMineruRunning)
  expect(remote.documentParseReceipt).toHaveBeenCalledTimes(receiptCalls)
  expect(remote.startDocumentParse).toHaveBeenCalledTimes(1)
  expect(jobs.watchRows).toHaveBeenCalledTimes(1)
  expect(jobs.observe).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('progressbar')).toBeNull()
  act(() =>
    state.publish({
      rows: { [PARSE_SESSION]: [parseJob({ status: 'stopping' })] },
      observed: {},
    }),
  )
  expect(screen.getByRole('status').textContent).toBe(parseEn.parseStopping)
})
