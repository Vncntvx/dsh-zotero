import type { Context } from '@deepseek-ai/cordis';
import type { ToolExecution } from '@deepseek-ai/dsh-tools';
export declare const QUESTION_PAGE_SIZE = 5;
export interface Choice<T> {
    title: string;
    description: string;
    value: T;
}
export interface Question<T> {
    title: string;
    choices: readonly Choice<T>[];
    allowRefinement?: boolean;
}
export type Decision<T> = {
    kind: 'choice';
    value: T;
} | {
    kind: 'refine';
    text: string;
} | {
    kind: 'skipped' | 'cancelled';
};
export declare function createQuestionRunner(ctx: Context): {
    dispose: () => void;
    run<T>(exec: ToolExecution, execute: (ask: Ask, signal: AbortSignal) => Promise<T>): Promise<T>;
};
export type Ask = <T>(questions: readonly Question<T>[]) => Promise<Decision<T>[]>;
//# sourceMappingURL=ambiguity-questions.d.ts.map