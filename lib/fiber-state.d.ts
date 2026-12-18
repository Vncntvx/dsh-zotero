/**
 * Runtime mirror of Cordis's `FiberState` const enum, shared by host services.
 *
 * Cordis compiles `FiberState` as a `const enum`, so no runtime object exists to
 * import across packages. The values are anchored to the enum members instead
 * of spelled as bare numbers (`1 as FiberState.LOADING`), the same mirror
 * `packages/host/plugin-inventory/src/index.ts` keeps: a member that moves or
 * disappears then fails the typecheck rather than silently shifting the state
 * callers compare against.
 */
import type { FiberState } from '@deepseek-ai/cordis';
export declare const FIBER_STATE: {
    readonly PENDING: FiberState.PENDING;
    readonly LOADING: FiberState.LOADING;
    readonly ACTIVE: FiberState.ACTIVE;
    readonly FAILED: FiberState.FAILED;
    readonly DISPOSED: FiberState.DISPOSED;
    readonly UNLOADING: FiberState.UNLOADING;
};
/** Exhaustiveness guard: a moved or added `FiberState` member breaks the typecheck.
 * The export is the usage — the compiler evaluates the `satisfies` bound. */
export declare const FIBER_STATE_COVERAGE: {
    readonly [FiberState.PENDING]: true;
    readonly [FiberState.LOADING]: true;
    readonly [FiberState.ACTIVE]: true;
    readonly [FiberState.FAILED]: true;
    readonly [FiberState.DISPOSED]: true;
    readonly [FiberState.UNLOADING]: true;
};
//# sourceMappingURL=fiber-state.d.ts.map