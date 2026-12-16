import type { AcpDialect } from './acp-dialect'
import { acpErrorDataWords, type AcpAgentError } from '../transport/acp-errors'
import {
  evaluateMuseQuotaError,
  getActiveMuseModePolicyForLaunch
} from '../../muse/muse-billing-privacy-guard'

const MUSE_AUTH_PATTERN =
  /\bnot (?:logged|signed) in\b|run `muse login`|authentication required|unauthorized/i

function museErrorText(error: AcpAgentError): string {
  return [error.message, acpErrorDataWords(error.data)].filter(Boolean).join(': ')
}

/**
 * 构建 Muse Code ACP 方言：
 * - 按需随模型探测 thought_level（minimal/low/medium/high/xhigh/max/ultra）
 * - 支持 elicitation form 询问卡片
 * - 隐藏 login/logout/contributor 命令，防止绕过托管账号或静默切入训练贡献模式
 * - 在 Windows 平台额外降级隐藏 voice 与 session-message 等受限命令
 */
export function createMuseAcpDialect(platform: NodeJS.Platform = process.platform): AcpDialect {
  const withheldCommands = ['login', 'logout', 'contributor']
  if (platform === 'win32') {
    withheldCommands.push('voice', 'session-message')
  }

  return {
    probesModelEfforts: 'on-demand',
    clientCapabilities: { elicitation: { form: {} } },
    withheldCommands,
    authenticationRequired: (error) => MUSE_AUTH_PATTERN.test(museErrorText(error)),
    promptErrorDetail: (error) => museErrorText(error).trim() || undefined,
    promptFailure: (error, at) => {
      const detail = museErrorText(error)
      const policy = getActiveMuseModePolicyForLaunch()
      const evaluation = evaluateMuseQuotaError({
        message: detail,
        allowPaidApiFallback: policy.allowPaidApiFallback === true
      })
      if (evaluation.reasonCode === 'paid_api_fallback_locked') {
        return {
          stopReason: 'refusal',
          at,
          usageLimit: {
            window: 'credits'
          },
          failureDetail: evaluation.userMessage
        }
      }
      return undefined
    }
  }
}

export const MUSE_ACP_DIALECT: AcpDialect = createMuseAcpDialect()
