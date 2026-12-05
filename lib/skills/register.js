import { skillRegistration } from './definition.js';
/** Optional registry: arriving/replaced services rebind with the inject fiber. */
export function registerResearchSkills(ctx, sops, workflows = []) {
    ctx.inject(['skills'], (host) => {
        host.effect(() => {
            const disposers = [...sops.map(skillRegistration), ...workflows].map((definition) => host.skills.register(definition));
            return () => {
                for (const dispose of disposers)
                    dispose();
            };
        }, 'zotero: research skills registration');
    });
}
//# sourceMappingURL=register.js.map