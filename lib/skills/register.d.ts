import type { Context } from '@deepseek-ai/cordis';
import type { SkillRegistration } from '@deepseek-ai/dsh-skill';
import { type ResearchSop } from './definition.js';
/** Optional registry: arriving/replaced services rebind with the inject fiber. */
export declare function registerResearchSkills(ctx: Context, sops: readonly ResearchSop[], workflows?: readonly SkillRegistration[]): void;
//# sourceMappingURL=register.d.ts.map