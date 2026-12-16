import { TUI_AGENT_DISPLAY_NAMES } from '../../../agent-launch/catalog/tui-agent-display-names'
import type { AgentSessionAccountKind } from '../../failures/agent-session-availability'
import {
  quoteStartupArg,
  type AgentStartupShell
} from '../../../agent-launch/startup/tui-agent-startup-shell'
import {
  isStockSignInProgramOnly,
  renderSignInArgv,
  resolveSignInOverrideHead
} from './agent-session-sign-in-override'
import { AGENT_SESSION_SETUP_COMMANDS } from './agent-session-setup-commands-list'

export { AGENT_SESSION_SETUP_COMMANDS }

export function agentSessionSetupFor(agent: string | undefined) {
  return AGENT_SESSION_SETUP_COMMANDS.find(
    (entry) => entry.agent === agent || TUI_AGENT_DISPLAY_NAMES[entry.agent] === agent
  )
}

/** The terminal command that signs `agent` in on its chat host; `remote` when the user watches from another device.
 *  `commandOverride` is the agent's Command setting, parsed as chat parses it on `platform`; `shell: null` is an unknown Windows shell. */
export function agentSessionSignInCommand(
  agent: string | undefined,
  options: {
    account?: AgentSessionAccountKind
    remote: boolean
    shell?: AgentStartupShell | null
    commandOverride?: string
    platform?: NodeJS.Platform
  }
): string | null {
  const entry = agentSessionSetupFor(agent)
  // Why: host terminals follow the selected managed Claude account; other managed logins aren't known to land.
  if (!entry || (options.account === 'managed' && entry.agent !== 'claude')) {
    return null
  }
  const head = resolveSignInOverrideHead(options)
  if (entry.agent === 'claude' && options.account === 'system') {
    return options.shell === null ? null : claudeSystemSignInCommand(options.shell ?? 'posix', head)
  }
  const argv = signInStockArgv(entry, options)
  if (argv.length === 0) {
    return null
  }
  const effectiveHead = isStockSignInProgramOnly(head, argv[0], options.shell) ? null : head
  return effectiveHead
    ? renderSignInArgv([...effectiveHead, ...argv.slice(1)], options.shell, 'line')
    : renderSignInArgv(argv, options.shell)
}

/** Human-readable command label for the sign-in hint, omitting shell-dispatch wrappers. */
export function agentSessionSignInDisplayCommand(
  agent: string | undefined,
  options: {
    account?: AgentSessionAccountKind
    remote: boolean
    shell?: AgentStartupShell | null
    commandOverride?: string
    platform?: NodeJS.Platform
  }
): string | null {
  const entry = agentSessionSetupFor(agent)
  if (!entry || (options.account === 'managed' && entry.agent !== 'claude')) {
    return null
  }
  const argv = signInStockArgv(entry, options)
  if (argv.length === 0) {
    return null
  }
  const head = resolveSignInOverrideHead(options)
  const effectiveHead = isStockSignInProgramOnly(head, argv[0], options.shell) ? null : head
  return effectiveHead ? [...effectiveHead, ...argv.slice(1)].join(' ') : argv.join(' ')
}

function signInStockArgv(
  entry: (typeof AGENT_SESSION_SETUP_COMMANDS)[number],
  options: { account?: AgentSessionAccountKind; remote: boolean }
): readonly string[] {
  return options.account === 'system' && 'systemLoginCommand' in entry
    ? entry.systemLoginCommand
    : options.remote && 'remoteLoginCommand' in entry
      ? entry.remoteLoginCommand
      : entry.loginCommand
}

/** `agentSession.signInEnv`: the account home the chat's launch pins, for its sign-in terminal. */
export type AgentSessionSignInEnv = { env: Record<string, string> }

/** What the sign-in terminal adds to its environment, e.g. so a self-updating CLI doesn't update. */
export function agentSessionSignInEnv(
  agent: string | undefined
): Record<string, string> | undefined {
  const entry = agentSessionSetupFor(agent)
  return entry && 'loginEnv' in entry ? { ...entry.loginEnv } : undefined
}

/** Bypass the selected-profile function and restore the config Orca replaced for this login. */
function claudeSystemSignInCommand(
  shell: AgentStartupShell,
  head: readonly string[] | null
): string {
  const login =
    head && !isStockSignInProgramOnly(head, 'claude', shell)
      ? renderSignInArgv([...head, 'auth', 'login'], shell, 'exec')
      : null
  if (shell === 'powershell') {
    return [
      "& { $names = @('CLAUDE_CONFIG_DIR', 'ORCA_CLAUDE_INJECTED_CONFIG_DIR', 'ORCA_CLAUDE_PROFILE_POINTER'); $saved = @{};",
      "foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') };",
      'try { if ($env:ORCA_CLAUDE_INJECTED_CONFIG_DIR -and $env:CLAUDE_CONFIG_DIR -eq $env:ORCA_CLAUDE_INJECTED_CONFIG_DIR) {',
      'if ($env:ORCA_CLAUDE_USER_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR = $env:ORCA_CLAUDE_USER_CONFIG_DIR }',
      'else { Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue } };',
      'Remove-Item Env:ORCA_CLAUDE_INJECTED_CONFIG_DIR, Env:ORCA_CLAUDE_PROFILE_POINTER -ErrorAction SilentlyContinue;',
      login ??
        '& (Get-Command claude -CommandType Application,ExternalScript -ErrorAction Stop | Select-Object -First 1).Source auth login',
      '} finally { foreach ($name in $names) { if ($null -eq $saved[$name]) {',
      'Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue',
      "} else { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') } } } }"
    ].join(' ')
  }
  if (shell === 'cmd') {
    // Why parentheses: cmd makes every `&` command after an `if` part of its body, and login must always run.
    return (
      '(if defined ORCA_CLAUDE_INJECTED_CONFIG_DIR if "%CLAUDE_CONFIG_DIR%"=="%ORCA_CLAUDE_INJECTED_CONFIG_DIR%" ' +
      '(if defined ORCA_CLAUDE_USER_CONFIG_DIR (set "CLAUDE_CONFIG_DIR=%ORCA_CLAUDE_USER_CONFIG_DIR%") else (set "CLAUDE_CONFIG_DIR="))) ' +
      `& set "ORCA_CLAUDE_INJECTED_CONFIG_DIR=" & set "ORCA_CLAUDE_PROFILE_POINTER=" & ${login ?? 'claude auth login'}`
    )
  }
  const script =
    'if [ -n "${ORCA_CLAUDE_INJECTED_CONFIG_DIR:-}" ] && [ "${CLAUDE_CONFIG_DIR:-}" = "$ORCA_CLAUDE_INJECTED_CONFIG_DIR" ]; then ' +
    'if [ -n "${ORCA_CLAUDE_USER_CONFIG_DIR:-}" ]; then export CLAUDE_CONFIG_DIR="$ORCA_CLAUDE_USER_CONFIG_DIR"; else unset CLAUDE_CONFIG_DIR; fi; fi; ' +
    `unset ORCA_CLAUDE_INJECTED_CONFIG_DIR ORCA_CLAUDE_PROFILE_POINTER; exec ${login ?? 'claude auth login'}`
  return `sh -c ${quoteStartupArg(script, shell)}`
}

/** The shell line that installs `agent` on a host of `hostPlatform`; null when unknown or without one. */
export function agentSessionInstallCommand(
  agent: string | undefined,
  hostPlatform: string | null | undefined
): string | null {
  const entry = agentSessionSetupFor(agent)
  if (!hostPlatform || !entry) {
    return null
  }
  if (hostPlatform === 'win32') {
    // Why powershell.exe: one line that runs the same from PowerShell, cmd and Git Bash terminals.
    return 'windowsInstallScript' in entry
      ? `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "irm ${entry.windowsInstallScript} | iex"`
      : null
  }
  return 'installCommand' in entry ? entry.installCommand : null
}
