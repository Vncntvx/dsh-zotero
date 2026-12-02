/** A real translator response and a separate canonical item-verification response. */
import type { MockZotero } from '../mock-zotero.ts'
import { item } from './objects.ts'

export function serveExportText(mock: Pick<MockZotero, 'route'>, text: string): void {
  mock.route('GET', '/api/users/0/items/top', (_request, _response, helpers, search) => {
    const keys = (search.get('itemKey') ?? '').split(',')
    helpers.json(keys.map((key) => item({ key })))
  })
  mock.route('GET', '/api/users/0/items', (_request, _response, helpers, search) => {
    const keys = (search.get('itemKey') ?? '').split(',')
    if (search.get('format') === 'keys') {
      helpers.text(keys.join('\n'), { 'Total-Results': String(keys.length) })
    } else if (search.has('format')) helpers.text(text)
    else helpers.json(keys.map((key) => item({ key })))
  })
}
