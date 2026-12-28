import type { Context } from '@deepseek-ai/cordis';
import type { SkillRegistration } from '@deepseek-ai/dsh-skill';
import { type ResearchSop } from './definition.js';
import type { ResolvedConfig } from '../config.js';
/**
 * Register the research SOPs and workflows selected by `config`. A volatile
 * `researchSkills` change re-registers the selection; when registration fails,
 * the previous selection is restored. Without `config`, every SOP and workflow
 * is registered.
 *
 * The registry is optional: an arriving or replaced `skills` service rebinds
 * through the inject fiber.
 */
export declare function registerResearchSkills(ctx: Context, sops: readonly ResearchSop[], workflows?: readonly SkillRegistration[], config?: () => Pick<ResolvedConfig, 'researchEnabled' | 'researchSkills'>): void;
//# sourceMappingURL=register.d.ts.map