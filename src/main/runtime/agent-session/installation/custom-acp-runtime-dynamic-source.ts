import type {
  StructuredAgentDynamicSource,
  StructuredAgentRegistration
} from '../../../native-chat/agent-session-wire/providers/structured-agent-registry'
import type {
  StructuredAgentAdapterContext,
  StructuredAgentRuntimeRegistration
} from './structured-agent-runtime-registration-types'

export type DynamicAdapterRegistryHandle = {
  source: StructuredAgentDynamicSource
  closeAll: () => Promise<void>
}

/** 按需为已启用的自定义 ACP 预设实例化并缓存 adapter，并在运行时关闭时统一清理。 */
export function createCustomAcpDynamicRegistryHandle(
  context: StructuredAgentAdapterContext,
  resolveRegistration: (agent: string) => StructuredAgentRuntimeRegistration | null,
  listRegistrations: () => readonly StructuredAgentRuntimeRegistration[]
): DynamicAdapterRegistryHandle {
  const boundByAgent = new Map<
    string,
    { registration: StructuredAgentRuntimeRegistration; bound: StructuredAgentRegistration }
  >()

  const resolve = (agent: string): StructuredAgentRegistration | null => {
    const current = resolveRegistration(agent)
    if (!current) {
      return null
    }
    const cached = boundByAgent.get(agent)
    if (cached && cached.registration.definition === current.definition) {
      return cached.bound
    }
    const bound: StructuredAgentRegistration = {
      definition: current.definition,
      adapter: current.createAdapter(context)
    }
    boundByAgent.set(agent, { registration: current, bound })
    return bound
  }

  return {
    source: {
      resolve,
      list: () =>
        listRegistrations()
          .map((reg) => resolve(reg.definition.agent))
          .filter((entry): entry is StructuredAgentRegistration => entry !== null)
    },
    closeAll: async () => {
      await Promise.all([...boundByAgent.values()].map((entry) => entry.bound.adapter.closeAll()))
    }
  }
}
