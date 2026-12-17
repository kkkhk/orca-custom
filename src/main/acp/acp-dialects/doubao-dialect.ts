import type { AcpAgentError } from '../transport/acp-errors'
import type { AcpDialect } from './acp-dialect'

const DOUBAO_AUTH_ERROR_PATTERN =
  /\b(not\s+logged\s+in|not\s+authenticated|unauthenticated|unauthorized|token\s+expired|session\s+expired|invalid\s+token|doubao\s+auth\s+login)\b|未登录|尚未登录|登录已过期|凭证已过期|请先登录/i

function isDoubaoAuthRequired(error: AcpAgentError): boolean {
  return DOUBAO_AUTH_ERROR_PATTERN.test(error.message)
}

/**
 * 豆包 CLI (@bytedance/doubao-cli >= 2.39.x) ACP 方言定义：
 * - 2.40.x 权限配置项 id 为 `_permissions`（无 category 字段），需显式绑定 `permissionConfig.defaultId`
 * - 支持 Build(`default`) / Plan(`plan`) 交互态切换
 * - 识别未登录/Token 过期报错并归类为需要登录
 */
export const DOUBAO_ACP_DIALECT: AcpDialect = {
  clientCapabilities: { elicitation: { form: {} } },
  permissionConfig: {
    category: '_permissions',
    defaultId: '_permissions'
  },
  interactionModes: {
    default: 'default',
    plan: 'plan'
  },
  authenticationRequired: isDoubaoAuthRequired
}
