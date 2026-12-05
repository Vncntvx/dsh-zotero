// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useSyncExternalStore } from 'react'
import { SettingsForm } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { afterEach, expect, it } from 'vitest'
import { ReaderSettingsForm } from '../../../src/client/ReaderSettingsForm.tsx'
import {
  ReaderSettingsSection,
  type ReaderSettingsSectionProps,
} from '../../../src/client/ReaderSettingsSection.tsx'
import { formLabels } from '../../../src/client/ZoteroSettingsSection.tsx'
import { en, zh } from '../../../src/client/locales.ts'
import {
  ReaderSettingsController,
  type ReaderCardState,
} from '../../../src/client/reader-settings-controller.ts'
import { fakeScope } from '../helpers/fake-scope.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

function Form({ controller, active }: { controller: ReaderSettingsController; active?: boolean }) {
  const face = controller.inject()
  const state = useSyncExternalStore(
    face.hooks.readerCard.subscribe,
    face.hooks.readerCard.getSnapshot,
  )
  const t = makeTranslate(zh)
  return (
    <SettingsForm labels={formLabels(t)} state={state} onSave={face.save} onDiscard={face.discard}>
      <ReaderSettingsForm t={t} state={state} actions={face} active={active} />
    </SettingsForm>
  )
}

/** The `dsh-zotero#reader` row's own page, as the plugins.row.config slot renders it. */
function Section({
  controller,
  view = 'page',
  dictionary = zh,
}: {
  controller: ReaderSettingsController
  view?: 'summary' | 'page'
  dictionary?: typeof zh
}) {
  const face = controller.inject()
  const state = useSyncExternalStore(
    face.hooks.readerCard.subscribe,
    face.hooks.readerCard.getSnapshot,
  )
  const props = {
    view,
    t: makeTranslate(dictionary),
    useReaderCard: (selector: (snapshot: ReaderCardState) => unknown) => selector(state),
    ...face,
  } as unknown as ReaderSettingsSectionProps
  return <ReaderSettingsSection {...props} />
}

afterEach(cleanup)

it('edits and saves history and reading-position preferences with validation', async () => {
  const scope = fakeScope({ value: { historyLimit: 50, persistReadingState: true } })
  const controller = new ReaderSettingsController(scope)
  render(<Form controller={controller} />)

  expect(screen.getByText(zh.groupReaderHistory)).toBeDefined()
  expect(screen.getByText(zh.groupReaderView)).toBeDefined()
  expect(screen.getByText(zh.groupReaderAnnotations)).toBeDefined()
  expect(screen.getByText(zh.groupReaderTranslation)).toBeDefined()
  fireEvent.change(screen.getByRole('textbox', { name: zh.readerHistoryLimit }), {
    target: { value: '125' },
  })
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() =>
    expect(scope.writes).toContainEqual({ op: 'set', field: 'historyLimit', value: 125 }),
  )

  fireEvent.click(screen.getByRole('checkbox', { name: zh.readerPersistReadingState }))
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() =>
    expect(scope.writes).toContainEqual({ op: 'set', field: 'persistReadingState', value: false }),
  )

  fireEvent.click(screen.getByRole('checkbox', { name: zh.readerCaptureWatermark }))
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() =>
    expect(scope.writes).toContainEqual({ op: 'set', field: 'captureWatermark', value: true }),
  )

  fireEvent.click(screen.getByRole('button', { name: zh.readerTranslationTarget }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'French' }))
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() =>
    expect(scope.writes).toContainEqual({
      op: 'set',
      field: 'defaultTranslationTarget',
      value: 'fr',
    }),
  )

  fireEvent.change(screen.getByRole('textbox', { name: zh.readerTranslationConcurrency }), {
    target: { value: '6' },
  })
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() =>
    expect(scope.writes).toContainEqual({
      op: 'set',
      field: 'translationConcurrency',
      value: 6,
    }),
  )

  fireEvent.change(screen.getByRole('textbox', { name: zh.readerHistoryLimit }), {
    target: { value: '501' },
  })
  expect(
    screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }).hasAttribute('disabled'),
  ).toBe(true)

  fireEvent.change(screen.getByRole('textbox', { name: zh.readerTranslationConcurrency }), {
    target: { value: '9' },
  })
  expect(
    screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }).hasAttribute('disabled'),
  ).toBe(true)
  controller.dispose()
})

it('stages the preferred engine and one exact configured model route', async () => {
  const scope = fakeScope({
    value: {
      historyLimit: 50,
      persistReadingState: true,
      translationEngine: 'browser',
    },
  })
  const controller = new ReaderSettingsController(scope, async () => ({
    groups: [
      {
        id: 'deepseek',
        name: 'DeepSeek',
        models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }],
      },
    ],
    failures: 0,
  }))
  render(<Form controller={controller} />)

  fireEvent.click(screen.getByRole('button', { name: zh.readerTranslationEngine }))
  fireEvent.click(screen.getByRole('menuitem', { name: zh.readerTranslationEngineModel }))
  fireEvent.click(screen.getByRole('button', { name: zh.readerTranslationModel }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'DeepSeek Chat · DeepSeek' }))
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() => {
    expect(scope.writes).toContainEqual({
      op: 'set',
      field: 'translationEngine',
      value: 'model',
    })
    expect(scope.writes).toContainEqual({
      op: 'set',
      field: 'translationProvider',
      value: 'deepseek',
    })
    expect(scope.writes).toContainEqual({
      op: 'set',
      field: 'translationModel',
      value: 'deepseek-chat',
    })
  })
  controller.dispose()
})

it('retries the model catalog after a failed read and reports partial providers', async () => {
  const scope = fakeScope({ value: { historyLimit: 50, persistReadingState: true } })
  let attempts = 0
  const controller = new ReaderSettingsController(scope, async () => {
    attempts += 1
    if (attempts === 1) throw new Error('offline')
    return { groups: [], failures: 1 }
  })
  render(<Form controller={controller} />)
  expect(await screen.findByText(zh.readerTranslationModelLoadFailed)).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: zh.readerTranslationModelRetry }))
  await waitFor(() => expect(attempts).toBe(2))
  expect(await screen.findByText(zh.readerTranslationModelPartial)).toBeDefined()
  controller.dispose()
})

it('provides the same settings fields in English', () => {
  const scope = fakeScope({ value: { historyLimit: 50, persistReadingState: true } })
  const controller = new ReaderSettingsController(scope)
  const t = makeTranslate(en)
  const face = controller.inject()
  const state = face.hooks.readerCard.getSnapshot()
  render(<ReaderSettingsForm t={t} state={state} actions={face} />)
  expect(screen.getByText(en.readerHistoryLimit)).toBeDefined()
  expect(screen.getByText(en.readerPersistReadingState)).toBeDefined()
  expect(screen.getByText(en.readerCaptureWatermark)).toBeDefined()
  controller.dispose()
})

it('loads the catalog on entry and refreshes available models on request', async () => {
  let attempts = 0
  const controller = new ReaderSettingsController(fakeScope({ value: {} }), async () => {
    const id = `model-${++attempts}`
    return {
      groups: [{ id: 'provider', name: 'Provider', models: [{ id, name: id }] }],
      failures: 0,
    }
  })
  const view = render(<Form controller={controller} active={false} />)
  expect(attempts).toBe(0)
  view.rerender(<Form controller={controller} active />)
  const refresh = await screen.findByRole('button', { name: zh.readerTranslationModelRefresh })
  expect(attempts).toBe(1)
  fireEvent.click(refresh)
  await waitFor(() => expect(attempts).toBe(2))
  fireEvent.click(screen.getByRole('button', { name: zh.readerTranslationModel }))
  expect(await screen.findByRole('menuitem', { name: 'model-2 · Provider' })).toBeTruthy()
  expect(screen.queryByRole('menuitem', { name: 'model-1 · Provider' })).toBeNull()
  controller.dispose()
})

it('explains an incomplete stored route in the settings form', () => {
  const controller = new ReaderSettingsController(
    fakeScope({ value: { translationProvider: 'pinned' } }),
  )
  render(<Form controller={controller} />)
  expect(screen.getByRole('alert').textContent).toBe(zh.readerTranslationRoutePair)
  controller.dispose()
})

it('resets every overridden Reader field through the shared action row', async () => {
  const overrides = {
    historyLimit: 50,
    persistReadingState: true,
    defaultFitMode: 'width',
    defaultPanel: 'none',
    annotationColor: '#ffd400',
    captureWatermark: false,
    captureScale: 2,
    defaultTranslationTarget: 'auto',
  }
  const scope = fakeScope({
    value: overrides,
    base: overrides,
    user: overrides,
  })
  const controller = new ReaderSettingsController(scope)
  render(<Form controller={controller} />)

  const resetButtons = screen.getAllByText(zh.reset)
  expect(resetButtons).toHaveLength(8)
  for (const button of resetButtons) fireEvent.click(button)
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() =>
    expect(scope.writes.map(({ op, field }) => [op, field])).toEqual([
      ['unset', 'historyLimit'],
      ['unset', 'persistReadingState'],
      ['unset', 'defaultFitMode'],
      ['unset', 'defaultPanel'],
      ['unset', 'annotationColor'],
      ['unset', 'captureWatermark'],
      ['unset', 'captureScale'],
      ['unset', 'defaultTranslationTarget'],
    ]),
  )
  controller.dispose()
})

it('stages the view and annotation defaults from their choice lists', async () => {
  const scope = fakeScope({ value: { historyLimit: 50, persistReadingState: true } })
  const controller = new ReaderSettingsController(scope)
  render(<Form controller={controller} />)

  fireEvent.click(screen.getByRole('button', { name: zh.readerDefaultFitMode }))
  fireEvent.click(screen.getByRole('menuitem', { name: zh.readerFitModePage }))
  fireEvent.click(screen.getByRole('button', { name: zh.readerDefaultPanel }))
  fireEvent.click(screen.getByRole('menuitem', { name: zh.readerPanelOutline }))
  fireEvent.click(screen.getByRole('button', { name: zh.readerAnnotationColor }))
  fireEvent.click(screen.getByRole('menuitem', { name: zh.readerAnnotationColorGreen }))
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() =>
    expect(scope.writes).toEqual(
      expect.arrayContaining([
        { op: 'set', field: 'defaultFitMode', value: 'page' },
        { op: 'set', field: 'defaultPanel', value: 'outline' },
        { op: 'set', field: 'annotationColor', value: '#5fb236' },
      ]),
    ),
  )
  controller.dispose()
})

it('stages the capture scale with its bounds', async () => {
  const scope = fakeScope({ value: { historyLimit: 50, persistReadingState: true } })
  const controller = new ReaderSettingsController(scope)
  render(<Form controller={controller} />)

  fireEvent.change(screen.getByRole('textbox', { name: zh.readerCaptureScale }), {
    target: { value: '3' },
  })
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() =>
    expect(scope.writes).toContainEqual({ op: 'set', field: 'captureScale', value: 3 }),
  )

  fireEvent.change(screen.getByRole('textbox', { name: zh.readerCaptureScale }), {
    target: { value: '4' },
  })
  expect(
    screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }).hasAttribute('disabled'),
  ).toBe(true)
  controller.dispose()
})

it('renders the row summary copy when the row page asks for a summary', () => {
  const controller = new ReaderSettingsController(fakeScope({ value: {} }))
  const { container } = render(<Section controller={controller} view="summary" />)
  expect(container.textContent).toBe(zh.tabReaderDesc)
  controller.dispose()
})

it('renders the English row summary when the locale is en', () => {
  const controller = new ReaderSettingsController(fakeScope({ value: {} }))
  const { container } = render(<Section controller={controller} view="summary" dictionary={en} />)
  expect(container.textContent).toBe(en.tabReaderDesc)
  controller.dispose()
})

it('saves a staged edit through the row page', async () => {
  const scope = fakeScope({ value: { historyLimit: 50 } })
  const controller = new ReaderSettingsController(scope)
  const { container } = render(<Section controller={controller} />)

  expect(container.querySelector('[data-reader-config-page]')).not.toBeNull()
  fireEvent.change(screen.getByRole('textbox', { name: zh.readerHistoryLimit }), {
    target: { value: '125' },
  })
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${zh.save}`) }))
  await waitFor(() =>
    expect(scope.writes).toContainEqual({ op: 'set', field: 'historyLimit', value: 125 }),
  )
  controller.dispose()
})
