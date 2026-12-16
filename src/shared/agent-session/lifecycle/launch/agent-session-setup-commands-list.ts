/**
 * 各 Agent 在终端安装与登录命令目录（拆分为独立模块以避免主文件超过行数限制）。
 * `installCommand` 为 POSIX shell 命令，`windowsInstallScript` 为官方 PowerShell 安装脚本地址。
 */
export const AGENT_SESSION_SETUP_COMMANDS = [
  {
    agent: 'claude',
    loginCommand: ['claude', 'auth', 'login'],
    installCommand: 'curl -fsSL https://claude.ai/install.sh | bash',
    windowsInstallScript: 'https://claude.ai/install.ps1'
  },
  // Why device auth from another device: these browser logins redirect to the host's localhost.
  {
    agent: 'codex',
    loginCommand: ['codex', 'login'],
    remoteLoginCommand: ['codex', 'login', '--device-auth'],
    installCommand: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh',
    windowsInstallScript: 'https://chatgpt.com/codex/install.ps1'
  },
  {
    agent: 'grok',
    loginCommand: ['grok', 'login'],
    remoteLoginCommand: ['grok', 'login', '--device-auth']
  },
  {
    agent: 'opencode',
    loginCommand: ['opencode', 'auth', 'login'],
    installCommand: 'curl -fsSL https://opencode.ai/install | bash'
  },
  { agent: 'opencode2', loginCommand: ['opencode2', 'auth', 'login'] },
  { agent: 'pi', loginCommand: ['pi'], slashCommand: '/login' },
  { agent: 'omp', loginCommand: ['omp'], slashCommand: '/login' },
  {
    agent: 'copilot',
    loginCommand: ['copilot', 'login'],
    remoteLoginCommand: ['copilot', 'login', '--device-code'],
    installCommand: 'curl -fsSL https://gh.io/copilot-install | bash'
  },
  // `kimi login` is already a device-code login.
  {
    agent: 'kimi',
    loginCommand: ['kimi', 'login'],
    installCommand: 'curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash'
  },
  {
    agent: 'cursor',
    loginCommand: ['cursor-agent', 'login'],
    installCommand: 'curl https://cursor.com/install -fsS | bash'
  },
  // `hermes model` picks a provider and signs in to it; Hermes has no separate login.
  {
    agent: 'hermes',
    loginCommand: ['hermes', 'model'],
    installCommand: 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash'
  },
  {
    agent: 'kiro',
    loginCommand: ['kiro-cli', 'login'],
    remoteLoginCommand: ['kiro-cli', 'login', '--use-device-flow'],
    installCommand: 'curl -fsSL https://cli.kiro.dev/install | bash'
  },
  // `goose configure` picks a provider and model and stores their keys; Goose has no separate login.
  {
    agent: 'goose',
    loginCommand: ['goose', 'configure'],
    installCommand:
      'curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh | bash',
    windowsInstallScript: 'https://raw.githubusercontent.com/aaif-goose/goose/main/download_cli.ps1'
  },
  // `--json` takes the pasted sign-in response instead of the browser's localhost callback.
  {
    agent: 'aug',
    loginCommand: ['auggie', 'auth', 'login', '--headless'],
    remoteLoginCommand: ['auggie', 'auth', 'login', '--headless', '--json'],
    installCommand: 'npm install -g @augmentcode/auggie'
  },
  {
    agent: 'kilo',
    loginCommand: ['kilo', 'auth', 'login'],
    installCommand: 'curl -fsSL https://kilo.ai/cli/install | bash'
  },
  {
    agent: 'mimo-code',
    loginCommand: ['mimo', 'auth', 'login'],
    installCommand: 'curl -fsSL https://mimo.xiaomi.com/install | bash',
    windowsInstallScript: 'https://mimo.xiaomi.com/install.ps1'
  },
  { agent: 'gemini', loginCommand: ['gemini'], slashCommand: '/auth' },
  {
    agent: 'droid',
    loginCommand: ['droid'],
    slashCommand: '/login',
    installCommand: 'curl -fsSL https://app.factory.ai/cli | sh'
  },
  // Qwen has no login command; `/auth` in its CLI connects a provider.
  {
    agent: 'qwen-code',
    loginCommand: ['qwen'],
    slashCommand: '/auth',
    installCommand:
      'curl -fsSL https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.sh | bash',
    windowsInstallScript:
      'https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.ps1'
  },
  // `cline auth` signs in to Cline or connects another provider.
  { agent: 'cline', loginCommand: ['cline', 'auth'], installCommand: 'npm install -g cline' },
  {
    agent: 'devin',
    loginCommand: ['devin', 'auth', 'login'],
    remoteLoginCommand: ['devin', 'auth', 'login', '--force-manual-token-flow'],
    installCommand: 'curl -fsSL https://cli.devin.ai/install.sh | bash',
    windowsInstallScript: 'https://cli.devin.ai/install.ps1'
  },
  {
    agent: 'codebuddy',
    loginCommand: ['codebuddy'],
    slashCommand: '/login',
    installCommand: 'npm install -g @tencent-ai/codebuddy-code'
  },
  {
    agent: 'codebuddy-cn',
    loginCommand: ['codebuddy'],
    slashCommand: '/login',
    installCommand: 'npm install -g @tencent-ai/codebuddy-code'
  },
  // `dsh web` opens the local Models & credentials UI; users can also set DEEPSEEK_API_KEY.
  {
    agent: 'dsh',
    loginCommand: ['dsh', 'web'],
    installCommand: 'npm install -g @deepseek-ai/dsh'
  },
  {
    agent: 'qoder-cn',
    loginCommand: ['qoderclicn'],
    slashCommand: '/login',
    installCommand: 'curl -fsSL https://qoder.com.cn/install | bash',
    windowsInstallScript: 'https://qoder.com.cn/install.ps1'
  },
  {
    agent: 'doubao',
    loginCommand: ['doubao', 'auth', 'login'],
    installCommand: 'npm install -g @bytedance/doubao-cli'
  },
  {
    agent: 'muse',
    loginCommand: ['muse', 'login']
  },
  // An `agy` login signs in only chats on agy's own home (`system`); Orca's homes keep their own.
  {
    agent: 'antigravity',
    loginCommand: [],
    systemLoginCommand: ['agy'],
    loginEnv: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
    installCommand: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    windowsInstallScript: 'https://antigravity.google/cli/install.ps1'
  }
] as const
