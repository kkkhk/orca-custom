import { agentChoiceCliApply } from '../../../agent-launch/choices/agent-choice-cli-apply'
import type { AgentSessionOptionCatalog } from './agent-session-option-catalog-types'

/** 豆包 CLI Worker 启动偏好目录（具体模型由实时 ACP 会话上报，CLI 支持 `--model` 透传） */
export const DOUBAO_LAUNCH_OPTION_CATALOG: AgentSessionOptionCatalog = {
  supportsWorkerLaunchPreferences: true,
  models: [],
  modelApply: {
    ...agentChoiceCliApply(
      'doubao',
      [
        {
          kind: 'value',
          names: ['--model', '-m'],
          lift: 'separate-and-long-equals'
        }
      ],
      '--model'
    )
  },
  unknownModelOptions: []
}
