/** The owner-submitted library write endpoints under the wire parity runner. */

import {
  ZOTERO_LIBRARY_WRITE_ITEM_TAGS_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_WRITE_ITEM_COLLECTIONS_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_WRITE_NOTE_REQUEST_TYPE_SYMBOL,
} from '../../../src/contract.ts'
import { runRemoteParitySpec, type ParityCase } from '../helpers/remote-parity.ts'

const PARITY_CASES: readonly ParityCase[] = [
  {
    method: 'writeItemTags',
    boundary: { kind: 'param', index: 0 },
    wire: 'library item tag write request',
    typeSymbol: ZOTERO_LIBRARY_WRITE_ITEM_TAGS_REQUEST_TYPE_SYMBOL,
    valid: { ref: 'zotero://user/0/item/ITEMKEY1', expectedVersion: 4, add: ['reviewed'] },
    incomplete: [{ add: ['reviewed'] }],
    malformed: [
      { ref: '', add: ['reviewed'] },
      { ref: 'r', add: 'reviewed' },
    ],
    undeclared: [{ ref: 'r', add: ['reviewed'], expectedVersion: 2, unknown: true }],
    badEnum: [],
  },
  {
    method: 'writeItemCollections',
    boundary: { kind: 'param', index: 0 },
    wire: 'library item collection membership write request',
    typeSymbol: ZOTERO_LIBRARY_WRITE_ITEM_COLLECTIONS_REQUEST_TYPE_SYMBOL,
    valid: {
      ref: 'zotero://user/0/item/ITEMKEY1',
      expectedVersion: 4,
      add: ['zotero://user/0/collection/COLECT01'],
    },
    incomplete: [{ add: ['zotero://user/0/collection/COLECT01'] }],
    malformed: [
      { ref: '', add: ['zotero://user/0/collection/COLECT01'] },
      { ref: 'r', remove: [''] },
    ],
    undeclared: [{ ref: 'r', add: ['collection'], expectedVersion: 2, unknown: true }],
    badEnum: [],
  },
  {
    method: 'writeNote',
    boundary: { kind: 'param', index: 0 },
    wire: 'library linked note write request',
    typeSymbol: ZOTERO_LIBRARY_WRITE_NOTE_REQUEST_TYPE_SYMBOL,
    valid: { ref: 'zotero://user/0/item/ITEMKEY1', markdown: 'A note' },
    incomplete: [{ markdown: 'A note' }],
    malformed: [
      { ref: '', markdown: 'A note' },
      { ref: 'zotero://user/0/item/ITEMKEY1', markdown: '   ' },
    ],
    undeclared: [{ ref: 'r', markdown: 'A note', sessionId: 'session' }],
    badEnum: [],
  },
]

runRemoteParitySpec(PARITY_CASES)
