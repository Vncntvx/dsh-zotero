// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AnnotationColors } from '../../../src/client/reader/AnnotationColors.tsx'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

const t = makeTranslate(readerEn)
afterEach(cleanup)

function renderColors() {
  const save = vi.fn()
  render(
    <form
      onSubmit={(event) => {
        event.preventDefault()
        save(new FormData(event.currentTarget).get('color'))
      }}
    >
      <AnnotationColors t={t} />
      <button type="submit">Save for review</button>
    </form>,
  )
  return save
}

it('submits the chosen Zotero preset colour', () => {
  const save = renderColors()
  fireEvent.click(screen.getByRole('radio', { name: readerEn.annotationColorBlue }))
  fireEvent.click(screen.getByRole('button', { name: 'Save for review' }))
  expect(save).toHaveBeenCalledExactlyOnceWith('#2ea8e5')
})

it('submits a colour chosen through the custom picker', () => {
  const save = renderColors()
  fireEvent.change(screen.getByLabelText(readerEn.annotationCustomColor), {
    target: { value: '#123456' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save for review' }))
  expect(save).toHaveBeenCalledExactlyOnceWith('#123456')
})
