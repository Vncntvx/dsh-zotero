/** Rewrite `.js` to `.ts` for a development Worker entry. */
export function workerEntryUrl(entry) {
    if (!import.meta.url.endsWith('.ts'))
        return entry;
    const source = entry.href.slice(0, -3) + '.ts';
    const root = new URL('../', import.meta.url).href;
    const preamble = `import { registerHooks } from 'node:module';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(${JSON.stringify(root)}) && specifier.startsWith('.') && specifier.endsWith('.js')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
await import(${JSON.stringify(source)});`;
    return new URL(`data:text/javascript,${encodeURIComponent(preamble)}`);
}
//# sourceMappingURL=worker-bootstrap.js.map