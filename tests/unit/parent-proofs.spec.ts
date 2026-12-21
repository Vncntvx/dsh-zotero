/**
 * Host-side parent-read proofs: a proof vouches for one peer's current parent
 * read until it expires, the peer goes away, or the proof is evicted.
 */

import { describe, expect, it } from 'vitest'
import { ParentProofs, type ParentProofPeer } from '../../src/library/parent-proofs.js'

function peer(id: string): ParentProofPeer & { dispose(): void } {
  const controller = new AbortController()
  return { id, signal: controller.signal, dispose: () => controller.abort() }
}

const REF = 'zotero://user/0/item/PARENT1'

describe('ParentProofs', () => {
  it('returns the revision for the same peer and ref until it is reused', () => {
    const proofs = new ParentProofs(() => 0)
    const one = peer('peer-one')
    const proof = proofs.mint(one, REF, 7)
    expect(proofs.lookup(proof, 'peer-one', REF)).toEqual({ revision: 7 })
    expect(proofs.lookup(proof, 'peer-one', REF)).toEqual({ revision: 7 })
  })

  it('refuses another peer, another ref, and an unknown proof', () => {
    const proofs = new ParentProofs(() => 0)
    const one = peer('peer-one')
    const other = peer('peer-two')
    const proof = proofs.mint(one, REF, 7)
    expect(proofs.lookup(proof, 'peer-two', REF)).toBeUndefined()
    expect(proofs.lookup(proof, 'peer-one', 'zotero://user/0/item/OTHER01')).toBeUndefined()
    expect(proofs.lookup('unknown', 'peer-one', REF)).toBeUndefined()
    expect(other.signal.aborted).toBe(false)
  })

  it('expires a proof once its lifetime passes', () => {
    let now = 1000
    const proofs = new ParentProofs(() => now, 50)
    const one = peer('peer-one')
    const proof = proofs.mint(one, REF, 3)
    now = 1049
    expect(proofs.lookup(proof, 'peer-one', REF)).toEqual({ revision: 3 })
    now = 1050
    expect(proofs.lookup(proof, 'peer-one', REF)).toBeUndefined()
    expect(proofs.size).toBe(0)
  })

  it('evicts the oldest proof beyond its limit', () => {
    const proofs = new ParentProofs(() => 0, 60_000, 2)
    const one = peer('peer-one')
    const first = proofs.mint(one, REF, 1)
    const second = proofs.mint(one, REF, 2)
    const third = proofs.mint(one, REF, 3)
    expect(proofs.lookup(first, 'peer-one', REF)).toBeUndefined()
    expect(proofs.lookup(second, 'peer-one', REF)).toEqual({ revision: 2 })
    expect(proofs.lookup(third, 'peer-one', REF)).toEqual({ revision: 3 })
  })

  it('drops only the disposed peer proofs when its signal aborts', () => {
    const proofs = new ParentProofs(() => 0)
    const one = peer('peer-one')
    const other = peer('peer-two')
    const dropped = proofs.mint(one, REF, 1)
    const kept = proofs.mint(other, REF, 2)
    one.dispose()
    expect(proofs.lookup(dropped, 'peer-one', REF)).toBeUndefined()
    expect(proofs.lookup(kept, 'peer-two', REF)).toEqual({ revision: 2 })
  })

  it('drops every proof on clear', () => {
    const proofs = new ParentProofs(() => 0)
    const one = peer('peer-one')
    const proof = proofs.mint(one, REF, 1)
    proofs.clear()
    expect(proofs.lookup(proof, 'peer-one', REF)).toBeUndefined()
    expect(proofs.size).toBe(0)
  })
})
