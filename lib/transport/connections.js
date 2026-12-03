/**
 * Host-only DNS and undici adapters for the shared public-address gate.
 *
 * This module owns the package's single undici copy: both the `Agent`
 * dispatchers that pin a validated address set and the `fetch` that carries
 * them come from here. A dispatcher is only accepted by the fetch from the
 * same copy — the runtime's global `fetch` ships another undici and rejects
 * it at the handler interface (`UND_ERR_INVALID_ARG: invalid onRequestStart
 * method`) before a socket opens. Every external transport injects
 * `publicFetch`; only the loopback and browser clients use the runtime fetch.
 * @module dsh-zotero/transport/connections
 */
import { lookup } from 'node:dns/promises';
import { createRequire } from 'node:module';
import { proxyRouteFor } from '@deepseek-ai/dsh-http-proxy';
import { pinnedLookup, validatingLookup, } from './network.js';
// Harness owns the proxy dispatcher in its own installation. Resolve its
// Undici there so fetch and direct agents share the same module in a profile.
const requireProxyDependency = createRequire(import.meta.resolve('@deepseek-ai/dsh-http-proxy'));
const { Agent, fetch: undiciFetch } = requireProxyDependency('undici');
/**
 * The one external fetch: undici's own, from the copy whose `Agent` classes
 * the pinned dispatchers below instantiate. The single restatement is the
 * seam's declaration — undici's `RequestInit`/`Response` describe the same
 * web API as the runtime's (nominally incompatible on `ArrayBufferView` body
 * variants), so this seam is the one place the two spellings meet.
 */
export const publicFetch = undiciFetch;
/** The production resolver: every answer, IPv4 and IPv6, in answer order. */
export const dnsAddressResolver = async (hostname) => {
    const answers = await lookup(hostname, { all: true, verbatim: true });
    return answers.map((answer) => ({
        address: answer.address,
        family: answer.family === 6 ? 6 : 4,
    }));
};
/**
 * Build the undici agent whose connector answers only with the
 * already-validated address set, so the socket cannot be re-bound to a
 * different address after the security check (DNS rebinding).
 * @param addresses - the addresses `resolvePublicAddresses` validated.
 * @returns the dispatcher and its pool handle.
 */
export function createPinnedDispatcher(addresses) {
    // proxy-exempt: callers apply egressRouteFor; this dispatcher pins the validated addresses.
    const agent = new Agent({ connect: { lookup: pinnedLookup(addresses) } });
    return { dispatcher: agent, close: async () => await agent.close() };
}
/**
 * Ask the harness proxy policy how one request to `url` must be sent.
 * `proxyRouteFor` reads the launch environment; the returned route's
 * dispatcher comes from the same undici installation as `publicFetch`.
 */
export function egressRouteFor(url) {
    const route = proxyRouteFor(url);
    return route.proxied ? { proxied: true, dispatcher: route.dispatcher } : { proxied: false };
}
/**
 * Build the undici agent whose connector resolves live through the DNS seam
 * at connect time and refuses any non-public answer, so every socket the
 * pool opens is judged by the addresses it actually uses. One agent serves
 * the transport's whole allowlist traffic; its pool keeps connections warm.
 * @param resolver - the DNS seam to resolve through.
 * @param acceptFakeIpFor - per-hostname fake-IP acceptance, supplied by the
 *   scholarly allowlist; absent is strict.
 * @returns the dispatcher and its pool handle.
 */
export function createValidatingDispatcher(resolver, acceptFakeIpFor) {
    // proxy-exempt: callers apply egressRouteFor; the pool pins each connection through the DNS seam.
    const agent = new Agent({ connect: { lookup: validatingLookup(resolver, acceptFakeIpFor) } });
    return { dispatcher: agent, close: async () => await agent.close() };
}
/** Connection pool pinned to validated public addresses. */
export function createPublicDispatcher() {
    return createValidatingDispatcher(dnsAddressResolver);
}
/**
 * The host seams both scholarly arms need, as one composition-ready object
 * for `createScholarlyHttp`'s `publicAccess` option: the DNS resolver, the
 * closed-set pinned dispatcher factory for the open-access PDF arm, and the
 * validating pool factory every allowlist fetch connects through. The pool
 * factory takes the allowlist's fake-IP acceptance predicate; the PDF arm's
 * policy is decided per URL by the transport and its dispatcher factory is
 * unchanged.
 */
export const scholarlyPublicAccess = {
    resolver: dnsAddressResolver,
    createDispatcher: createPinnedDispatcher,
    createValidatingDispatcher: (acceptFakeIpFor) => createValidatingDispatcher(dnsAddressResolver, acceptFakeIpFor),
};
//# sourceMappingURL=connections.js.map