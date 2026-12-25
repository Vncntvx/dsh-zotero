/** Unknown keys and missing dynamic-field bases fail the whole-key inventory check. */
import { expect, it } from 'vitest'
import {
  clientLocaleSources,
  hardcodedCopyViolations,
  unusedLocaleKeys,
} from '../../../scripts/locale-usage.mjs'

it('does not treat comments or the suffix of an absent group as usage', () => {
  expect(
    unusedLocaleKeys(
      ['used', 'dead', 'groupLibrarySidebarDesc'],
      [['view.ts', "t('used'); // t('dead')"]],
    ),
  ).toEqual(['dead', 'groupLibrarySidebarDesc'])
})

it('admits the actual field-key transforms without allowing every Hint or Desc key', () => {
  expect(
    unusedLocaleKeys(
      [
        'maxResultsHint',
        'scholarlyMaxResults',
        'scholarlyMaxResultsHint',
        'groupReadDesc',
        'unusedHint',
      ],
      [['form.ts', "const fields = ['maxResults']; const groups = ['groupRead']"]],
    ),
  ).toEqual(['unusedHint'])
})

it('reports hardcoded copy attributes and JSX text while accepting translations and reviewed tokens', () => {
  const source = [
    'export const View = ({ t, count }: { t: (key: string) => string; count: number }) => (',
    '  <section>',
    '    <MetaRow label="DOI" />',
    '    <MetaRow label={t("detailsDoi")} />',
    '    <p>Loading data</p>',
    '    <p>loading</p>',
    '    <button>close</button>',
    '    <span>detailsDoi</span>',
    '    <Tag>v{count}</Tag>',
    '    <span title="PDF">PDF</span>',
    '  </section>',
    ')',
  ].join('\n')
  expect(hardcodedCopyViolations([['View.tsx', source]])).toEqual([
    { path: 'View.tsx', line: 3, text: 'DOI' },
    { path: 'View.tsx', line: 5, text: 'Loading data' },
    { path: 'View.tsx', line: 6, text: 'loading' },
    { path: 'View.tsx', line: 7, text: 'close' },
    { path: 'View.tsx', line: 8, text: 'detailsDoi' },
  ])
})

it('reports hardcoded copy inside JSX expressions and translate interpolation values', () => {
  const source = [
    'export const View = ({ t }: { t: (key: string, vars?: Record<string, string>) => string }) => (',
    '  <section>',
    "    {'panel module failed to load'}",
    '    {`Loading Panel`}',
    "    <span>{t('libraryErrorDetail', { message: 'English detail' })}</span>",
    "    <span>{t('libraryErrorDetail', { message: 'PDF' })}</span>",
    "    <span>{t('detailsDoi')}</span>",
    '  </section>',
    ')',
  ].join('\n')
  expect(hardcodedCopyViolations([['View.tsx', source]])).toEqual([
    { path: 'View.tsx', line: 3, text: 'panel module failed to load' },
    { path: 'View.tsx', line: 4, text: 'Loading Panel' },
    { path: 'View.tsx', line: 5, text: 'English detail' },
  ])
})

it('keeps client sources free of hardcoded user-visible copy', () => {
  expect(hardcodedCopyViolations(clientLocaleSources(process.cwd()))).toEqual([])
})
