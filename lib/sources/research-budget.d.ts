import { z } from 'zod';
import type { ResearchCommit } from './research-model.js';
export declare const isResearchBudgetTool: (name: string) => boolean;
export declare const researchBudgetSchema: z.ZodObject<{
    turn: z.ZodOptional<z.ZodNumber>;
    active: z.ZodOptional<z.ZodString>;
    limits: z.ZodRecord<z.ZodString, z.ZodObject<{
        searchLimit: z.ZodNumber;
        readLimit: z.ZodNumber;
    }, z.core.$strict>>;
    usage: z.ZodRecord<z.ZodString, z.ZodObject<{
        searches: z.ZodNumber;
        reads: z.ZodNumber;
        works: z.ZodArray<z.ZodString>;
        uniqueWorks: z.ZodOptional<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>>;
    admitted: z.ZodRecord<z.ZodString, z.ZodBoolean>;
}, z.core.$strict>;
export type ResearchBudget = z.infer<typeof researchBudgetSchema>;
export declare function usageOf(budget: ResearchBudget | undefined, protocol: string): {
    searchLimit: number;
    readLimit: number;
    searches: number;
    reads: number;
    active: boolean;
    firstBatchWorks: number;
};
export declare function updateLimits(budget: ResearchBudget | undefined, commit: ResearchCommit): ResearchBudget | undefined;
export declare function activateBudget(budget: ResearchBudget | undefined, protocol: string): ResearchBudget | undefined;
export declare function resetBudget(budget: ResearchBudget | undefined, turn?: number): ResearchBudget;
export declare function reserveResearchCall(budget: ResearchBudget | undefined, name: string, callId: string, args: unknown): {
    turn?: number | undefined;
    active?: string | undefined;
    limits: Record<string, {
        searchLimit: number;
        readLimit: number;
    }>;
    usage: Record<string, {
        searches: number;
        reads: number;
        works: string[];
        uniqueWorks?: string[] | undefined;
    }>;
    admitted: Record<string, boolean>;
} | undefined;
//# sourceMappingURL=research-budget.d.ts.map