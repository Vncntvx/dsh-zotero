/**
 * Project registered definitions into the model-facing schema shape.
 *
 * `projectToolSchema` is the one projection the executor applies; routing the
 * registry through it makes every spec assert the same bytes the model
 * receives.
 * @module tests/helpers/tool-schemas
 */

import { projectToolSchema, type ToolDefinition } from '@deepseek-ai/dsh-tools'

/** A registry surface that can list its definitions. */
interface DefinitionSource {
  getAll(): readonly ToolDefinition[]
}

/**
 * The projected schemas of every registered definition.
 * @param tools - the registry surface.
 * @returns the schemas in registration order.
 */
export function schemasOf(tools: DefinitionSource) {
  return tools.getAll().map((definition) => projectToolSchema(definition, false))
}
