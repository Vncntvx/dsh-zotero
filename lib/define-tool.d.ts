/** Closed parameter names for plugin tools; the host validates every declared value. */
import { type DefineToolOptions, type ParameterSchemaSpec, type ToolDefinition, type ValueSchemaSpec } from '@deepseek-ai/dsh-tools';
/** Add live limits after wrapping the definition, so registration keeps the getter. */
export declare function withLiveToolDescription(definition: ToolDefinition, describeLimits: () => string): ToolDefinition;
export declare function defineZoteroTool<const S extends ParameterSchemaSpec, const O extends ValueSchemaSpec>(options: DefineToolOptions<S, O>): ToolDefinition;
//# sourceMappingURL=define-tool.d.ts.map