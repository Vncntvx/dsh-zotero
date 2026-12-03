/** Source-bound read leases, held only while the browser prepares a complete document. */
import { raceWithSignal } from '../race-signal.js'
import { randomUUID } from 'node:crypto'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Context } from '@deepseek-ai/cordis'
import type { PeerScope } from '@deepseek-ai/dsh-typert-protocol'
import type { ArtifactReaderPreferences } from '../artifact-reader-preferences.js'
import {
  ZOTERO_ARTIFACT_PAGE_CHARS,
  type ZoteroArtifactLocationView,
  type ZoteroArtifactMetadataView,
  type ZoteroArtifactRegionTextView,
  type ZoteroArtifactTextRegion,
  type ZoteroDocumentArtifactRequestView,
  type ZoteroDocumentArtifactResultView,
} from '../contract.js'
import {
  ZoteroError,
  ZOTERO_INVALID_ARGUMENT,
  ZOTERO_NOT_FOUND,
  ZOTERO_PROVIDER_UNAVAILABLE,
  ZOTERO_ENRICHMENT_TASK_FAILED,
} from '../errors.js'
import type { MetadataResult } from './artifact-metadata.js'
import { ARTIFACT_LOCATION_READ_BYTES } from './artifact-locations.js'

export interface DisplayArtifactCandidate {
  readonly metadata: ZoteroArtifactMetadataView
  readonly markdownBytes: number
  readonly read: () => Promise<string>
  readonly locations?: () => Promise<readonly ZoteroArtifactLocationView[] | undefined>
  readonly regionText?: (
    regions: readonly ZoteroArtifactTextRegion[],
  ) => Promise<ZoteroArtifactRegionTextView | undefined>
  readonly image: (name: string) => Promise<
    | {
        readonly data: Uint8Array
        readonly mediaType: ZoteroArtifactMetadataView['images'][number]['mediaType']
      }
    | undefined
  >
}
export type DisplayArtifactLookup =
  DisplayArtifactCandidate | { readonly kind: 'missing' | 'expired' }

interface ReadOwner {
  readonly peer: PeerScope
  readonly agent: Agent
}
interface Lease {
  readonly key: string
  readonly token: string
  readonly sessionId: string
  readonly owner: { readonly peer: PeerScope; readonly agent?: Agent }
  readonly binding: string
  readonly policy: ArtifactReaderPreferences
  readonly started: number
  readonly abort: AbortController
  readonly done: Promise<void>
  finish(): void
  candidate?: DisplayArtifactCandidate
  text?: string
  task?: Promise<ZoteroDocumentArtifactResultView>
  bytes: number
  active: number
  retired: boolean
  timer?: ReturnType<typeof setTimeout>
  detach?: () => void
}

interface ArtifactReadDependencies {
  readonly policy: () => ArtifactReaderPreferences
  readonly owner: (sessionId: string, signal: AbortSignal, ctx: Context) => Promise<ReadOwner>
  readonly candidate: (
    request: Extract<ZoteroDocumentArtifactRequestView, { op: 'open' | 'inspect' }>,
    signal: AbortSignal,
  ) => Promise<DisplayArtifactLookup>
  /** Lease-free metadata for one stored artifact; never resolves an attachment. */
  readonly metadata: (
    request: Extract<ZoteroDocumentArtifactRequestView, { op: 'meta' }>,
    signal: AbortSignal,
  ) => Promise<MetadataResult>
  /** One freshness probe per ref, answered from a single index snapshot. */
  readonly probe: (
    request: Extract<ZoteroDocumentArtifactRequestView, { op: 'probe' }>,
    signal: AbortSignal,
  ) => Promise<Extract<ZoteroDocumentArtifactResultView, { kind: 'probed' }>>
}

/** Every resource has a bounded lifetime; no polling or source revalidation runs behind the user. */
export class ArtifactReads {
  private readonly requests = new Map<string, Lease>()
  private readonly tokens = new Map<string, Lease>()
  private readonly cancelledAdmissions = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly draining = new Set<Lease>()
  private readonly admissions = new Map<string, Set<{ revoked: boolean }>>()
  private bytes = 0
  private closed = false

  constructor(private readonly deps: ArtifactReadDependencies) {}

  private key(peer: PeerScope, sessionId: string, requestId: string): string {
    return JSON.stringify([peer.id, sessionId, requestId])
  }

  private arm(entry: Lease): void {
    clearTimeout(entry.timer)
    const remaining = Math.max(
      0,
      Math.min(entry.policy.idleTimeoutMs, entry.started + entry.policy.maxLifetimeMs - Date.now()),
    )
    entry.timer = setTimeout(() => {
      this.retire(entry)
    }, remaining)
    entry.timer.unref()
  }

  private releaseData(entry: Lease): void {
    if (!entry.retired || entry.active !== 0) return
    this.bytes -= entry.bytes
    entry.bytes = 0
    delete entry.candidate
    delete entry.text
    delete entry.task
    entry.finish()
    this.draining.delete(entry)
  }

  private retire(entry: Lease): void {
    clearTimeout(entry.timer)
    if (this.requests.get(entry.key) === entry) this.requests.delete(entry.key)
    if (!entry.retired) {
      entry.retired = true
      if (entry.active > 0) this.draining.add(entry)
      this.tokens.delete(entry.token)
      entry.abort.abort(new DOMException('Document read retired', 'AbortError'))
      const detach = entry.detach
      delete entry.detach
      detach?.()
    }
    this.releaseData(entry)
  }

  private current(entry: Lease, owner: ReadOwner): void {
    if (entry.retired || entry.owner.peer.id !== owner.peer.id || entry.owner.agent !== owner.agent)
      throw new ZoteroError(
        'The document read is no longer available. Reload the document.',
        ZOTERO_NOT_FOUND,
      )
  }

  private page(entry: Lease, offset: number) {
    const text = entry.text!
    return {
      offset,
      text: text.slice(offset, offset + ZOTERO_ARTIFACT_PAGE_CHARS),
      totalChars: text.length,
    }
  }

  async request(
    request: ZoteroDocumentArtifactRequestView,
    signal: AbortSignal,
    ctx: Context,
  ): Promise<ZoteroDocumentArtifactResultView> {
    signal.throwIfAborted()
    if (this.closed)
      throw new ZoteroError('Document reading is closed.', ZOTERO_PROVIDER_UNAVAILABLE)
    const peer = ctx.invocation?.peer
    if (peer === undefined)
      throw new ZoteroError(
        'Document reading requires an invocation peer.',
        ZOTERO_INVALID_ARGUMENT,
      )
    if (request.op === 'release') {
      const key = this.key(peer, request.sessionId, request.requestId)
      for (const admission of this.admissions.get(key) ?? []) admission.revoked = true
      const entry = this.requests.get(key)
      if (entry !== undefined) this.retire(entry)
      else this.tombstone(key)
      return { kind: 'released' }
    }
    const admissionKey =
      request.op === 'open' ? this.key(peer, request.sessionId, request.requestId) : undefined
    const admission = { revoked: false }
    if (admissionKey !== undefined) {
      const pending = this.admissions.get(admissionKey) ?? new Set()
      pending.add(admission)
      this.admissions.set(admissionKey, pending)
    }
    let owner: ReadOwner
    try {
      owner = await this.deps.owner(request.sessionId, signal, ctx)
    } catch (error) {
      if (request.op === 'page' || request.op === 'image') {
        const entry = this.tokens.get(request.lease)
        if (entry?.owner.peer.id === peer.id && entry.sessionId === request.sessionId)
          this.retire(entry)
      }
      throw error
    } finally {
      if (admissionKey !== undefined) {
        const pending = this.admissions.get(admissionKey)!
        pending.delete(admission)
        if (pending.size === 0) this.admissions.delete(admissionKey)
      }
    }
    if (admission.revoked)
      throw new ZoteroError(
        'The document read was cancelled before admission. Reload the document.',
        ZOTERO_NOT_FOUND,
      )
    if (this.closed)
      throw new ZoteroError('Document reading is closed.', ZOTERO_PROVIDER_UNAVAILABLE)
    if (request.op === 'inspect') {
      if (request.regionText && request.target.kind !== 'attachment')
        throw new ZoteroError('Region text requires a Zotero attachment.', ZOTERO_INVALID_ARGUMENT)
      const combined = AbortSignal.any([signal, peer.signal])
      const candidate = await this.deps.candidate(request, combined)
      combined.throwIfAborted()
      if (this.closed)
        throw new ZoteroError('Document reading is closed.', ZOTERO_PROVIDER_UNAVAILABLE)
      let regionText: ZoteroArtifactRegionTextView | undefined
      if (
        !('kind' in candidate) &&
        request.target.kind === 'attachment' &&
        candidate.metadata.sourceRef === request.target.ref &&
        request.regionText?.fingerprint === candidate.metadata.fingerprint &&
        candidate.regionText
      ) {
        const reserve = ARTIFACT_LOCATION_READ_BYTES
        if (this.bytes + reserve > this.deps.policy().maxBytes)
          throw new ZoteroError(
            'Document preparation memory is full. Close another preparation and retry.',
            ZOTERO_PROVIDER_UNAVAILABLE,
          )
        this.bytes += reserve
        try {
          regionText = await candidate.regionText(request.regionText.regions)
          combined.throwIfAborted()
        } finally {
          this.bytes -= reserve
        }
      }
      const checked = await this.deps.owner(request.sessionId, combined, ctx)
      combined.throwIfAborted()
      if (this.closed)
        throw new ZoteroError('Document reading is closed.', ZOTERO_PROVIDER_UNAVAILABLE)
      if (checked.agent !== owner.agent)
        throw new ZoteroError('The document owner changed.', ZOTERO_NOT_FOUND)
      return 'kind' in candidate
        ? candidate
        : { kind: 'ready', ...candidate.metadata, ...(regionText && { regionText }) }
    }
    if (request.op === 'meta') {
      const combined = AbortSignal.any([signal, peer.signal])
      const resolved = await this.deps.metadata(request, combined)
      const checked = await this.deps.owner(request.sessionId, combined, ctx)
      if (checked.agent !== owner.agent)
        throw new ZoteroError('The document owner changed.', ZOTERO_NOT_FOUND)
      return 'kind' in resolved
        ? resolved
        : {
            kind: 'meta',
            ...resolved.metadata,
            ...(resolved.currentArtifactId
              ? { currentArtifactId: resolved.currentArtifactId }
              : {}),
          }
    }
    if (request.op === 'probe') {
      const combined = AbortSignal.any([signal, peer.signal])
      const probed = await this.deps.probe(request, combined)
      const checked = await this.deps.owner(request.sessionId, combined, ctx)
      if (checked.agent !== owner.agent)
        throw new ZoteroError('The document owner changed.', ZOTERO_NOT_FOUND)
      return probed
    }
    if (request.op === 'open') return await this.open(request, owner, signal, ctx)
    const entry = this.tokens.get(request.lease)
    if (entry === undefined || entry.sessionId !== request.sessionId)
      throw new ZoteroError(
        'The document read is no longer available. Reload the document.',
        ZOTERO_NOT_FOUND,
      )
    if (entry.owner.peer.id !== owner.peer.id) this.current(entry, owner)
    entry.active++
    this.arm(entry)
    const combined = AbortSignal.any([signal, peer.signal, entry.abort.signal])
    let transferBytes = 0
    let keepLeaseOnError = false
    try {
      combined.throwIfAborted()
      this.current(entry, owner)
      let result: ZoteroDocumentArtifactResultView
      if (request.op === 'page') {
        if (request.offset > entry.text!.length) {
          keepLeaseOnError = true
          throw new ZoteroError('The document offset exceeds its length.', ZOTERO_INVALID_ARGUMENT)
        }
        result = {
          kind: 'page',
          lease: entry.token,
          artifactId: entry.candidate!.metadata.artifactId,
          page: this.page(entry, request.offset),
        }
      } else {
        const candidate = entry.candidate!
        const declared = candidate.metadata.images.find((image) => image.name === request.name)
        if (declared === undefined) {
          keepLeaseOnError = true
          throw new ZoteroError(
            'The figure does not belong to this document.',
            ZOTERO_INVALID_ARGUMENT,
          )
        }
        // File bytes, the encoding copy and UTF-16 base64 all coexist while returning the frame.
        const reserved = declared.bytes * 5
        if (this.bytes + reserved > entry.policy.maxBytes)
          throw new ZoteroError(
            'Document image transfer capacity is full. Retry the preparation.',
            ZOTERO_PROVIDER_UNAVAILABLE,
          )
        this.bytes += reserved
        transferBytes = reserved
        let image: Awaited<ReturnType<DisplayArtifactCandidate['image']>>
        try {
          image = await candidate.image(request.name)
        } catch (error) {
          combined.throwIfAborted()
          this.current(entry, await this.deps.owner(request.sessionId, combined, ctx))
          keepLeaseOnError = true
          throw new ZoteroError(
            'A stored figure could not be read.',
            ZOTERO_ENRICHMENT_TASK_FAILED,
            {
              cause: error,
            },
          )
        }
        if (image === undefined) {
          combined.throwIfAborted()
          this.current(entry, await this.deps.owner(request.sessionId, combined, ctx))
          keepLeaseOnError = true
          throw new ZoteroError(
            'A stored figure is missing. Reload or parse the document again.',
            ZOTERO_ENRICHMENT_TASK_FAILED,
          )
        }
        result = {
          kind: 'image',
          lease: entry.token,
          artifactId: candidate.metadata.artifactId,
          name: request.name,
          mediaType: image.mediaType,
          base64: Buffer.from(image.data).toString('base64'),
        }
      }
      combined.throwIfAborted()
      this.current(entry, await this.deps.owner(request.sessionId, combined, ctx))
      return result
    } catch (error) {
      if (!keepLeaseOnError) this.retire(entry)
      throw error
    } finally {
      this.bytes -= transferBytes
      entry.active--
      this.releaseData(entry)
    }
  }

  private tombstone(key: string): void {
    if (this.cancelledAdmissions.has(key)) return
    const policy = this.deps.policy()
    if (this.cancelledAdmissions.size >= policy.maxOpen * 64)
      throw new ZoteroError(
        'Too many cancelled document requests are awaiting expiry. Retry later.',
        ZOTERO_PROVIDER_UNAVAILABLE,
      )
    const timer = setTimeout(
      () => this.cancelledAdmissions.delete(key),
      Math.min(policy.idleTimeoutMs, policy.maxLifetimeMs),
    )
    timer.unref()
    this.cancelledAdmissions.set(key, timer)
  }

  private async open(
    request: Extract<ZoteroDocumentArtifactRequestView, { op: 'open' }>,
    owner: ReadOwner,
    signal: AbortSignal,
    ctx: Context,
  ): Promise<ZoteroDocumentArtifactResultView> {
    const key = this.key(owner.peer, request.sessionId, request.requestId)
    if (this.cancelledAdmissions.has(key))
      throw new ZoteroError(
        'The document read was cancelled before admission. Reload the document.',
        ZOTERO_NOT_FOUND,
      )
    const binding = JSON.stringify(request.target)
    const old = this.requests.get(key)
    if (old !== undefined) {
      this.current(old, owner)
      if (old.binding !== binding)
        throw new ZoteroError(
          'The read request id belongs to another target.',
          ZOTERO_INVALID_ARGUMENT,
        )
      this.arm(old)
      return await raceWithSignal(old.task!, signal)
    }
    const policy = this.deps.policy()
    if (this.tokens.size + this.draining.size >= policy.maxOpen)
      throw new ZoteroError(
        'Too many documents are being prepared. Retry after a preparation finishes.',
        ZOTERO_PROVIDER_UNAVAILABLE,
      )
    let finish!: () => void
    const entry: Lease = {
      key,
      token: randomUUID(),
      sessionId: request.sessionId,
      owner,
      binding,
      policy,
      started: Date.now(),
      abort: new AbortController(),
      done: new Promise((resolve) => {
        finish = resolve
      }),
      finish: () => finish(),
      bytes: 0,
      active: 1,
      retired: false,
    }
    this.requests.set(key, entry)
    this.tokens.set(entry.token, entry)
    const retire = () => this.retire(entry)
    owner.peer.signal.addEventListener('abort', retire, { once: true })
    const detachAgent = owner.agent.ctx.effect(() => retire)
    entry.detach = () => {
      owner.peer.signal.removeEventListener('abort', retire)
      detachAgent()
    }
    this.arm(entry)
    const combined = AbortSignal.any([signal, owner.peer.signal, entry.abort.signal])
    entry.task = (async () => {
      try {
        const candidate = await this.deps.candidate(request, combined)
        combined.throwIfAborted()
        this.current(entry, await this.deps.owner(request.sessionId, combined, ctx))
        if ('kind' in candidate) {
          this.retire(entry)
          return candidate
        }
        const reserve =
          candidate.markdownBytes +
          candidate.metadata.characterCount * 2 +
          Buffer.byteLength(JSON.stringify(candidate.metadata))
        if (this.bytes + reserve > policy.maxBytes)
          throw new ZoteroError(
            'Document preparation memory is full. Close another preparation and retry.',
            ZOTERO_PROVIDER_UNAVAILABLE,
          )
        this.bytes += reserve
        entry.bytes = reserve
        entry.candidate = candidate
        const text = await candidate.read()
        combined.throwIfAborted()
        this.current(entry, await this.deps.owner(request.sessionId, combined, ctx))
        if (text.length !== candidate.metadata.characterCount)
          throw new ZoteroError(
            'The document length changed while opening it.',
            ZOTERO_ENRICHMENT_TASK_FAILED,
          )
        entry.text = text
        this.bytes -= candidate.markdownBytes
        entry.bytes -= candidate.markdownBytes
        let locations: readonly ZoteroArtifactLocationView[] | undefined
        if (candidate.locations && this.bytes + ARTIFACT_LOCATION_READ_BYTES <= policy.maxBytes) {
          this.bytes += ARTIFACT_LOCATION_READ_BYTES
          entry.bytes += ARTIFACT_LOCATION_READ_BYTES
          try {
            locations = await candidate.locations()
            combined.throwIfAborted()
            this.current(entry, await this.deps.owner(request.sessionId, combined, ctx))
          } finally {
            this.bytes -= ARTIFACT_LOCATION_READ_BYTES
            entry.bytes -= ARTIFACT_LOCATION_READ_BYTES
          }
          if (locations) {
            const retained = JSON.stringify(locations).length * 8
            this.bytes += retained
            entry.bytes += retained
          }
        }
        return {
          kind: 'opened',
          ...candidate.metadata,
          lease: entry.token,
          expiresAt: Math.min(
            Date.now() + policy.idleTimeoutMs,
            entry.started + policy.maxLifetimeMs,
          ),
          policy,
          page: this.page(entry, 0),
          ...(locations && { locations }),
        }
      } catch (error) {
        this.retire(entry)
        throw error
      } finally {
        entry.active--
        this.releaseData(entry)
      }
    })()
    return await entry.task
  }

  retireAgent(agent: Agent): void {
    for (const entry of this.requests.values()) if (entry.owner.agent === agent) this.retire(entry)
  }

  /** Invalidate open leases for one artifact before its files are removed. */
  retireArtifact(artifactId: string): void {
    for (const entry of this.requests.values())
      if (entry.candidate?.metadata.artifactId === artifactId) this.retire(entry)
    for (const entry of this.draining)
      if (entry.candidate?.metadata.artifactId === artifactId) this.retire(entry)
  }

  async dispose(): Promise<void> {
    this.closed = true
    const entries = [...new Set([...this.requests.values(), ...this.draining])]
    for (const entry of entries) {
      clearTimeout(entry.timer)
      this.retire(entry)
    }
    await Promise.all(entries.map((entry) => entry.done))
    this.requests.clear()
    for (const timer of this.cancelledAdmissions.values()) clearTimeout(timer)
    this.cancelledAdmissions.clear()
  }
}
