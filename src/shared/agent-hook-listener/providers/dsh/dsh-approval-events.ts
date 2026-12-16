import { isAskUserQuestionTool } from '../../../agent-status/lifecycle/agent-question-answered-intent'
import { readString } from '../../tool-input-preview'

const NOTIFICATION_WAITING_TYPES = new Set([
  'permission_prompt',
  'elicitation_dialog',
  'idle_prompt'
])

const NOTIFICATION_WAITING_MESSAGE_PATTERN =
  /permission\s+required|awaiting\s+approval|waiting\s+for\s+(?:your\s+)?approval|needs?\s+(?:your\s+)?approval/i

/** 判定 DSH PreToolUse 是否携带需人工审批标记。 */
export function isDshApprovalPreToolUse(
  hookPayload: Record<string, unknown>,
  toolName: string | undefined
): boolean {
  if (isAskUserQuestionTool(toolName)) {
    return true
  }
  return (
    hookPayload.requires_approval === true ||
    hookPayload.approval_required === true ||
    hookPayload.permission_decision === 'ask'
  )
}

/** 判定 DSH Notification 是否表示审批或提问阻塞（非等待通知忽略以免刷屏）。 */
export function isDshWaitingNotification(hookPayload: Record<string, unknown>): boolean {
  const kind = readString(hookPayload, 'notification_type') ?? readString(hookPayload, 'type')
  if (kind && NOTIFICATION_WAITING_TYPES.has(kind)) {
    return true
  }
  const message = readString(hookPayload, 'message') ?? readString(hookPayload, 'title')
  return message !== undefined && NOTIFICATION_WAITING_MESSAGE_PATTERN.test(message)
}

/** 判定子 Agent 回调事件是否属于需冒泡给 Lead 窗格展示的审批等待事件。 */
export function isDshChildApprovalBubbleEvent(
  eventName: unknown,
  hookPayload: Record<string, unknown>
): boolean {
  if (eventName === 'PermissionRequest') {
    return true
  }
  if (eventName === 'Notification') {
    return isDshWaitingNotification(hookPayload)
  }
  if (eventName === 'PreToolUse') {
    return isDshApprovalPreToolUse(hookPayload, readString(hookPayload, 'tool_name'))
  }
  return false
}
