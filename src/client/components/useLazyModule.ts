import { useEffect, useState } from 'react'

/** Load one deferred client module and expose whether its requested component is usable. */
export function useLazyModule<M extends object, K extends keyof M>(
  load: () => Promise<M | null | undefined> | null | undefined,
  component: K,
  enabled = true,
): { readonly module: M | undefined; readonly failed: boolean } {
  const [module, setModule] = useState<M>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled || module !== undefined) return
    let active = true
    void Promise.resolve()
      .then(load)
      .then(
        (loaded) => {
          if (!active) return
          if (loaded != null && typeof loaded[component] === 'function') setModule(loaded)
          else setFailed(true)
        },
        () => {
          if (active) setFailed(true)
        },
      )
    return () => {
      active = false
    }
  }, [enabled, load, component, module])
  return { module, failed }
}
