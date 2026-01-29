# AgentStudio CodeBuddy 集成 - 深度设计文档

> 文档生成时间: 2026-01-29
> 分支: feat/codebuddy-support
> 版本: v0.3.2

## 目录

1. [改动概述](#改动概述)
2. [架构对比](#架构对比)
3. [数据模型对比](#数据模型对比)
4. [组件交互对比](#组件交互对比)
5. [关键代码改动](#关键代码改动)
6. [数据流对比](#数据流对比)
7. [配置管理对比](#配置管理对比)
8. [实施清单](#实施清单)

---

## 改动概述

### 背景

AgentStudio 当前仅支持 Claude Code SDK，需要扩展支持 CodeBuddy SDK。虽然两者的**接口协议兼容**，但**本地数据结构完全不同**。

### 改动目标

1. ✅ 支持 Claude Code 和 CodeBuddy 双引擎
2. ✅ 统一的数据访问接口
3. ✅ 零侵入式切换引擎
4. ✅ 保持现有功能完整性

### 改动范围

| 模块 | 改动类型 | 影响范围 |
|------|---------|----------|
| 配置系统 | 重构 | 高 - 新增适配器层 |
| 会话管理 | 扩展 | 中 - 支持 JSONL 格式 |
| 路径处理 | 适配 | 低 - 封装编码差异 |
| MCP 集成 | 转换 | 低 - 字段映射 |
| 前端 UI | 无改动 | 无 |

---

## 架构对比

### 2.1 改动前架构（Current - Claude Code Only）

```
┌─────────────────────────────────────────────────────────────────────┐
│                        AgentStudio 当前架构                          │
└─────────────────────────────────────────────────────────────────────┘

用户请求
    │
    ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      Express Routes                                  │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐   │
│  │  /agents   │  │ /sessions  │  │ /projects  │  │   /mcp     │   │
│  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘   │
└────────┼────────────────┼────────────────┼────────────────┼──────────┘
         │                │                │                │
         ▼                ▼                ▼                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      Service Layer                                   │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐  │
│  │ SessionManager   │  │ AgentStorage     │  │ ProjectMetadata  │  │
│  │                  │  │                  │  │                  │  │
│  │ - sessions: Map  │  │ - loadAgents()   │  │ - readMetadata() │  │
│  │ - createSession()│  │ - saveAgent()    │  │ - saveMetadata() │  │
│  └────────┬─────────┘  └────────┬─────────┘  └────────┬─────────┘  │
└───────────┼──────────────────────┼──────────────────────┼────────────┘
            │                      │                      │
            ▼                      ▼                      ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   Direct File System Access                          │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │  硬编码路径:                                                  │  │
│  │  - ~/.claude/settings.json                                   │  │
│  │  - ~/.claude.json                                            │  │
│  │  - ~/.config/agentstudio/mcp-server-config.json             │  │
│  │  - ~/.claude/projects/-{path}/                               │  │
│  │                                                              │  │
│  │  硬编码逻辑:                                                  │  │
│  │  - 路径编码: `/` → `-` (前导 -)                              │  │
│  │  - 会话: 目录结构                                            │  │
│  │  - 配置: JSON 文件                                           │  │
│  └──────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
            │
            ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   Claude Code File System                            │
│  ~/.claude/                                                          │
│  ├── .claude.json                  (根目录配置)                      │
│  ├── settings.json                                                   │
│  ├── projects/                                                       │
│  │   └── -Users-foo-bar/           (路径编码: 前导 -)               │
│  │       └── {sessionId}/           (会话 = 目录)                   │
│  └── plugins/                                                        │
└─────────────────────────────────────────────────────────────────────┘

问题:
  ❌ 硬编码 Claude Code 路径
  ❌ 硬编码路径编码逻辑
  ❌ 硬编码会话存储格式
  ❌ 无法支持其他 SDK
```

### 2.2 改动后架构（Target - Multi-Engine Support）

```
┌─────────────────────────────────────────────────────────────────────┐
│                    AgentStudio 目标架构                              │
└─────────────────────────────────────────────────────────────────────┘

用户请求
    │
    ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      Express Routes                                  │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐   │
│  │  /agents   │  │ /sessions  │  │ /projects  │  │   /mcp     │   │
│  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘   │
└────────┼────────────────┼────────────────┼────────────────┼──────────┘
         │                │                │                │
         ▼                ▼                ▼                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      Service Layer                                   │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐  │
│  │ SessionManager   │  │ AgentStorage     │  │ ProjectMetadata  │  │
│  │                  │  │                  │  │                  │  │
│  │ - adapter        │  │ - adapter        │  │ - adapter        │  │
│  │ - createSession()│  │ - loadAgents()   │  │ - readMetadata() │  │
│  └────────┬─────────┘  └────────┬─────────┘  └────────┬─────────┘  │
└───────────┼──────────────────────┼──────────────────────┼────────────┘
            │                      │                      │
            └──────────────────────┴──────────────────────┘
                                   │
                                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│         ⭐ 新增: 统一数据适配器层 (Adapter Layer)                     │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │                    AdapterFactory                            │  │
│  │  getDataAdapter(): IDataAdapter                              │  │
│  │    ↓ 根据 AGENT_SDK 环境变量选择                             │  │
│  └──────────────────────┬───────────────────────────────────────┘  │
│                         │                                           │
│         ┌───────────────┴────────────────┐                         │
│         ▼                                ▼                         │
│  ┌─────────────────┐            ┌─────────────────┐               │
│  │ ClaudeAdapter   │            │ CodeBuddyAdapter│               │
│  │  (实现类)        │            │  (实现类)        │               │
│  └────────┬────────┘            └────────┬────────┘               │
│           │                              │                         │
│  ┌────────▼──────────────────────────────▼────────┐               │
│  │         IDataAdapter 接口                       │               │
│  │  ┌──────────────────────────────────────────┐  │               │
│  │  │ IConfigAdapter                           │  │               │
│  │  │  - getSettings(): Settings               │  │               │
│  │  │  - getUserState(): UserState             │  │               │
│  │  │  - getMcpConfig(): McpConfig             │  │               │
│  │  └──────────────────────────────────────────┘  │               │
│  │  ┌──────────────────────────────────────────┐  │               │
│  │  │ ISessionAdapter                          │  │               │
│  │  │  - listSessions(path): SessionInfo[]     │  │               │
│  │  │  - getSessionHistory(id): Message[]      │  │               │
│  │  │  - saveSessionMessage(id, msg): void     │  │               │
│  │  └──────────────────────────────────────────┘  │               │
│  │  ┌──────────────────────────────────────────┐  │               │
│  │  │ IProjectAdapter                          │  │               │
│  │  │  - encodeProjectPath(path): string       │  │               │
│  │  │  - decodeProjectPath(encoded): string    │  │               │
│  │  │  - getProjectDir(path): string           │  │               │
│  │  └──────────────────────────────────────────┘  │               │
│  └─────────────────────────────────────────────────┘               │
└───────────┬──────────────────────────┬──────────────────────────────┘
            │                          │
            ▼                          ▼
┌───────────────────────┐    ┌────────────────────────┐
│ Claude Code FS        │    │ CodeBuddy FS           │
│ ~/.claude/            │    │ ~/.codebuddy/          │
│ ├── .claude.json      │    │ ├── settings.json      │
│ ├── settings.json     │    │ ├── user-state.json    │
│ ├── projects/         │    │ ├── mcp.json           │
│ │   └── -Users-.../   │    │ ├── projects/          │
│ │       └── {id}/     │    │ │   └── Users-.../     │
│ └── plugins/          │    │ │       └── {id}.jsonl │
└───────────────────────┘    │ └── skills/            │
                             └────────────────────────┘

优势:
  ✅ 统一接口，上层无感知
  ✅ 动态切换引擎
  ✅ 数据隔离，互不影响
  ✅ 易于扩展新引擎
```

### 2.3 架构改动对比表

| 层级 | 改动前 | 改动后 | 改动类型 |
|------|--------|--------|----------|
| **Routes** | 直接调用 Service | 调用 Service | 无改动 |
| **Service** | 直接文件系统操作 | 通过 Adapter 操作 | 重构 |
| **Data Layer** | 硬编码路径 | 适配器抽象 | 新增层 |
| **File System** | 仅 Claude Code | Claude + CodeBuddy | 扩展 |

---

## 数据模型对比

### 3.1 配置数据模型

#### 改动前：硬编码 Claude Code 结构

```
┌─────────────────────────────────────────────────────────────┐
│              Claude Code 配置模型（改动前）                  │
└─────────────────────────────────────────────────────────────┘

配置文件 1: ~/.claude.json
┌───────────────────────────────────────┐
│ ClaudeGlobalConfig                    │
├───────────────────────────────────────┤
│ + numStartups: number                 │
│ + installMethod: string               │
│ + autoUpdates: boolean                │
│ + customApiKeyResponses: object       │
│ + tipsHistory: Record<string, number> │
└───────────────────────────────────────┘

配置文件 2: ~/.claude/settings.json
┌───────────────────────────────────────┐
│ ClaudeSettings                        │
├───────────────────────────────────────┤
│ + env: Record<string, string>         │
│ + statusLine?: StatusLineConfig       │
│ + enabledPlugins: Record<str, bool>   │
│ + alwaysThinkingEnabled: boolean      │
└───────────────────────────────────────┘

MCP 配置: ~/.config/agentstudio/mcp-server-config.json
┌───────────────────────────────────────┐
│ McpConfig                             │
├───────────────────────────────────────┤
│ + mcpServers: Record<string, {        │
│     type: 'stdio' | 'sse' | 'http'    │
│     command?: string                  │
│     args?: string[]                   │
│     env?: Record<string, string>      │
│     status: 'active' | 'inactive'     │
│   }>                                  │
└───────────────────────────────────────┘

问题:
  ❌ 分散在 3 个不同位置
  ❌ 结构不统一
  ❌ 硬编码文件路径
```

#### 改动后：统一配置接口

```
┌─────────────────────────────────────────────────────────────┐
│              统一配置模型（改动后）                          │
└─────────────────────────────────────────────────────────────┘

统一接口: IConfigAdapter
┌───────────────────────────────────────────────────────┐
│ IConfigAdapter                                        │
├───────────────────────────────────────────────────────┤
│ + getSettings(): Promise<Settings>                    │
│ + getUserState(): Promise<UserState>                  │
│ + getMcpConfig(): Promise<McpConfig>                  │
│ + saveSettings(settings): Promise<void>               │
└───────────────────────────────────────────────────────┘
            │                         │
            ▼                         ▼
┌─────────────────────┐    ┌─────────────────────┐
│ ClaudeAdapter       │    │ CodeBuddyAdapter    │
│ 实现                │    │ 实现                │
└─────────────────────┘    └─────────────────────┘

统一数据结构 1: Settings
┌───────────────────────────────────────┐
│ Settings                              │
├───────────────────────────────────────┤
│ + env: Record<string, string>         │
│ + model?: string                      │  ← 新增（CodeBuddy）
│ + alwaysThinkingEnabled: boolean      │
│ + statusLine?: StatusLineConfig       │
│ + enabledPlugins: Record<str, bool>   │
│ + trustedDirectories?: string[]       │  ← 新增（CodeBuddy）
└───────────────────────────────────────┘

统一数据结构 2: UserState
┌───────────────────────────────────────┐
│ UserState                             │
├───────────────────────────────────────┤
│ + numStartups: number                 │
│ + tipShowHistory: Record<string,      │
│     number | {count, lastShown}>      │  ← 统一格式
│ + lastTipShown?: string               │  ← 新增（CodeBuddy）
│ + lastPlanModeUse?: number            │  ← 新增（CodeBuddy）
└───────────────────────────────────────┘

统一数据结构 3: McpConfig
┌───────────────────────────────────────┐
│ McpConfig                             │
├───────────────────────────────────────┤
│ + mcpServers: Record<string, {        │
│     type: 'stdio' | 'sse' | 'http'    │
│     command?: string                  │
│     args?: string[]                   │
│     url?: string                      │
│     headers?: Record<string, string>  │
│     status?: 'active' | 'inactive'    │  ← 统一字段
│     disabled?: boolean                │  ← 内部转换
│   }>                                  │
└───────────────────────────────────────┘

优势:
  ✅ 统一接口，解耦实现
  ✅ 统一数据结构
  ✅ 自动字段转换
  ✅ 支持扩展字段
```

### 3.2 会话数据模型

#### 改动前：Claude Code 目录模型

```
┌─────────────────────────────────────────────────────────────┐
│           Claude Code 会话模型（改动前）                     │
└─────────────────────────────────────────────────────────────┘

文件系统结构:
  ~/.claude/projects/
    └── -Users-kevinxjiang-Workspace-agentstudio/
        ├── c2b2f632-cccd-4658-8dd4-03b825589c35/   ← 会话 = 目录
        │   └── tool-results/
        │       ├── result1.json
        │       └── result2.json
        └── f5dacb87-c085-4624-a95d-ef5643e43fa6/
            └── tool-results/

数据模型:
┌───────────────────────────────────────┐
│ ClaudeSession (目录)                  │
├───────────────────────────────────────┤
│ - sessionId: string (目录名)          │
│ - projectPath: string                 │
│ - tool-results/: Directory            │
│   ├─ {toolId}.json                    │
│   └─ ...                              │
│                                       │
│ 注: 消息历史由 SDK 内部管理           │
└───────────────────────────────────────┘

特点:
  ✅ 简单明了
  ❌ 消息历史不可见
  ❌ 难以查询
  ❌ 依赖 SDK 实现
```

#### 改动后：统一会话接口 + JSONL 支持

```
┌─────────────────────────────────────────────────────────────┐
│              统一会话模型（改动后）                          │
└─────────────────────────────────────────────────────────────┘

统一接口: ISessionAdapter
┌───────────────────────────────────────────────────────────┐
│ ISessionAdapter                                           │
├───────────────────────────────────────────────────────────┤
│ + listSessions(projectPath): Promise<SessionInfo[]>      │
│ + getSessionHistory(path, id): Promise<Message[]>        │
│ + saveSessionMessage(path, id, msg): Promise<void>       │
└───────────────────────────────────────────────────────────┘
            │                         │
            ▼                         ▼
┌─────────────────────┐    ┌─────────────────────┐
│ ClaudeAdapter       │    │ CodeBuddyAdapter    │
│ (目录模式)           │    │ (JSONL 模式)         │
└─────────────────────┘    └─────────────────────┘

统一数据结构 1: SessionInfo
┌───────────────────────────────────────┐
│ SessionInfo                           │
├───────────────────────────────────────┤
│ + sessionId: string                   │
│ + projectPath: string                 │
│ + lastModified: number                │
│ + messageCount?: number               │  ← 新增（CodeBuddy 可计算）
└───────────────────────────────────────┘

统一数据结构 2: Message
┌───────────────────────────────────────┐
│ Message                               │
├───────────────────────────────────────┤
│ + id: string                          │
│ + parentId?: string                   │  ← 消息链
│ + timestamp: number                   │
│ + type: string                        │
│ + role: 'user' | 'assistant'          │
│ + content: any[]                      │
│ + sessionId: string                   │
│ + cwd?: string                        │
└───────────────────────────────────────┘

实现差异:

Claude Code:
  ~/.claude/projects/-Users-.../
    └── {sessionId}/              ← 目录
        └── tool-results/

CodeBuddy:
  ~/.codebuddy/projects/Users-.../
    └── {sessionId}.jsonl         ← JSONL 文件
        内容: 每行一个 Message JSON

优势:
  ✅ 统一的数据结构
  ✅ CodeBuddy 消息可见
  ✅ 可查询历史消息
  ✅ 支持消息链追溯
```

### 3.3 路径编码对比

#### 改动前：硬编码 Claude 编码

```typescript
// 硬编码在多个文件中
function encodeProjectPath(path: string): string {
  return '-' + path.replace(/\//g, '-');
}

问题:
  ❌ 散落在各处
  ❌ 无法适配其他编码
  ❌ 难以维护
```

#### 改动后：适配器封装

```
┌─────────────────────────────────────────────────────────────┐
│              路径适配器（改动后）                            │
└─────────────────────────────────────────────────────────────┘

统一接口: IProjectAdapter
┌───────────────────────────────────────────────────────────┐
│ IProjectAdapter                                           │
├───────────────────────────────────────────────────────────┤
│ + encodeProjectPath(path): string                         │
│ + decodeProjectPath(encoded): string                      │
│ + getProjectDir(path): string                             │
│ + getSessionDir(path, id): string                         │
└───────────────────────────────────────────────────────────┘
            │                         │
            ▼                         ▼
┌─────────────────────┐    ┌─────────────────────┐
│ ClaudeAdapter       │    │ CodeBuddyAdapter    │
└─────────────────────┘    └─────────────────────┘

编码对比:

原始路径: /Users/kevinxjiang/Workspace/agentstudio

Claude Code 编码:
  -Users-kevinxjiang-Workspace-agentstudio  (前导 -)

CodeBuddy 编码:
  Users-kevinxjiang-Workspace-agentstudio   (无前导 -)

使用示例:

// 改动前
const projectDir = path.join(
  os.homedir(),
  '.claude/projects',
  '-' + projectPath.replace(/\//g, '-')  // 硬编码
);

// 改动后
const adapter = getDataAdapter();
const projectDir = adapter.getProjectDir(projectPath);  // 自动适配
```

---

## 组件交互对比

### 4.1 会话创建流程对比

#### 改动前流程

```
┌─────────────────────────────────────────────────────────────┐
│         会话创建流程（改动前 - Claude Code Only）            │
└─────────────────────────────────────────────────────────────┘

用户请求创建会话
       │
       ▼
┌─────────────────┐
│ POST /agents/   │
│ {agentId}/chat  │
└────────┬────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│ SessionManager.getOrCreateSession()                         │
├─────────────────────────────────────────────────────────────┤
│ 1. 生成 tempKey                                             │
│ 2. 硬编码检查配置变化:                                      │
│    - model                                                  │
│    - claudeVersionId                                        │
│    - permissionMode                                         │
│    - mcpTools                                               │
│    - allowedTools                                           │
│                                                             │
│ 3. 硬编码路径:                                              │
│    projectDir = ~/.claude/projects/-{path}/                 │
│                                                             │
│ 4. 创建 ClaudeSession:                                      │
│    new ClaudeSession(agentId, options)                      │
│      ↓                                                      │
│      query({ prompt: messageQueue, options })               │
│      ↓                                                      │
│      SDK 自动创建 sessionId/                                │
│                                                             │
│ 5. 保存到 tempSessions                                      │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│ Claude SDK 自动管理会话                                      │
├─────────────────────────────────────────────────────────────┤
│ - 创建目录: ~/.claude/projects/-{path}/{sessionId}/         │
│ - 保存消息历史（内部格式）                                   │
│ - 管理 tool-results/                                        │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
    SSE 流式响应

问题:
  ❌ 硬编码 Claude Code 路径
  ❌ 依赖 SDK 内部实现
  ❌ 无法适配 CodeBuddy
```

#### 改动后流程

```
┌─────────────────────────────────────────────────────────────┐
│      会话创建流程（改动后 - Multi-Engine Support）           │
└─────────────────────────────────────────────────────────────┘

用户请求创建会话
       │
       ▼
┌─────────────────┐
│ POST /agents/   │
│ {agentId}/chat  │
└────────┬────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│ SessionManager.getOrCreateSession()                         │
├─────────────────────────────────────────────────────────────┤
│ 1. 获取适配器:                                              │
│    const adapter = getDataAdapter()  // ⭐ 新增             │
│                                                             │
│ 2. 通过适配器读取配置:                                      │
│    const settings = await adapter.getSettings()             │
│    const mcpConfig = await adapter.getMcpConfig()           │
│                                                             │
│ 3. 检查配置变化 (统一接口):                                 │
│    const configSnapshot = {                                 │
│      model: settings.model,                                 │
│      claudeVersionId,                                       │
│      permissionMode,                                        │
│      mcpTools,                                              │
│      allowedTools                                           │
│    }                                                        │
│                                                             │
│ 4. 通过适配器获取项目目录:                                  │
│    const projectDir = adapter.getProjectDir(projectPath)    │
│    // Claude: ~/.claude/projects/-Users-...                │
│    // CodeBuddy: ~/.codebuddy/projects/Users-...           │
│                                                             │
│ 5. 创建 SDK Session (统一):                                 │
│    new ClaudeSession(agentId, options)                      │
│      ↓                                                      │
│      query({ prompt: messageQueue, options })               │
│                                                             │
│ 6. 保存到 tempSessions                                      │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│ 数据适配器处理会话存储                                       │
├─────────────────────────────────────────────────────────────┤
│ ClaudeAdapter:                                              │
│   - SDK 自动创建目录                                        │
│   - 内部管理消息                                            │
│                                                             │
│ CodeBuddyAdapter:                                           │
│   - 创建 JSONL 文件                                         │
│   - saveSessionMessage() 追加消息                           │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
    SSE 流式响应

优势:
  ✅ 统一的配置读取
  ✅ 适配器自动处理路径
  ✅ 支持多种存储格式
  ✅ 上层代码无感知
```

### 4.2 配置读取流程对比

#### 改动前流程

```
┌─────────────────────────────────────────────────────────────┐
│         配置读取流程（改动前）                               │
└─────────────────────────────────────────────────────────────┘

buildQueryOptions() 调用
       │
       ▼
┌─────────────────────────────────────────────────────────────┐
│ 硬编码读取 Claude Code 配置                                  │
├─────────────────────────────────────────────────────────────┤
│ 1. 读取 settings:                                           │
│    const settingsPath = path.join(                          │
│      os.homedir(),                                          │
│      '.claude/settings.json'  // 硬编码                     │
│    );                                                       │
│    const settings = JSON.parse(                             │
│      fs.readFileSync(settingsPath)                          │
│    );                                                       │
│                                                             │
│ 2. 读取 MCP 配置:                                           │
│    const mcpPath = path.join(                               │
│      os.homedir(),                                          │
│      '.config/agentstudio/mcp-server-config.json'  // 硬编码│
│    );                                                       │
│    const mcpConfig = JSON.parse(                            │
│      fs.readFileSync(mcpPath)                               │
│    );                                                       │
│                                                             │
│ 3. 硬编码字段访问:                                          │
│    queryOptions.env = {                                     │
│      ...process.env,                                        │
│      ...settings.env  // 假设存在                           │
│    };                                                       │
│                                                             │
│ 4. 返回 Options                                             │
└─────────────────────────────────────────────────────────────┘

问题:
  ❌ 硬编码文件路径
  ❌ 假设字段存在
  ❌ 无法适配其他引擎
```

#### 改动后流程

```
┌─────────────────────────────────────────────────────────────┐
│         配置读取流程（改动后）                               │
└─────────────────────────────────────────────────────────────┘

buildQueryOptions() 调用
       │
       ▼
┌─────────────────────────────────────────────────────────────┐
│ 通过适配器读取配置                                           │
├─────────────────────────────────────────────────────────────┤
│ 1. 获取适配器:                                              │
│    const adapter = getDataAdapter()  // ⭐ 新增             │
│    // 根据 AGENT_SDK 自动选择:                              │
│    // - claude-code → ClaudeAdapter                         │
│    // - code-buddy  → CodeBuddyAdapter                      │
│                                                             │
│ 2. 读取 settings (统一接口):                                │
│    const settings = await adapter.getSettings()             │
│    // ClaudeAdapter:                                        │
│    //   读取 ~/.claude/settings.json                        │
│    //   返回 { env, enabledPlugins, ... }                   │
│    // CodeBuddyAdapter:                                     │
│    //   读取 ~/.codebuddy/settings.json                     │
│    //   返回 { env, model, trustedDirectories, ... }        │
│                                                             │
│ 3. 读取 MCP 配置 (统一接口):                                │
│    const mcpConfig = await adapter.getMcpConfig()           │
│    // ClaudeAdapter:                                        │
│    //   读取 ~/.config/agentstudio/mcp-server-config.json   │
│    // CodeBuddyAdapter:                                     │
│    //   读取 ~/.codebuddy/mcp.json                          │
│    //   自动转换 disabled → status                          │
│                                                             │
│ 4. 统一字段访问:                                            │
│    queryOptions.env = {                                     │
│      ...process.env,                                        │
│      ...settings.env  // 保证存在                           │
│    };                                                       │
│    queryOptions.model = settings.model || defaultModel;     │
│                                                             │
│ 5. 返回 Options                                             │
└─────────────────────────────────────────────────────────────┘

优势:
  ✅ 无硬编码路径
  ✅ 统一接口访问
  ✅ 自动字段转换
  ✅ 支持多引擎
```

### 4.3 会话列表查询对比

#### 改动前流程

```
┌─────────────────────────────────────────────────────────────┐
│         会话列表查询（改动前）                               │
└─────────────────────────────────────────────────────────────┘

GET /sessions?projectPath=...
       │
       ▼
┌─────────────────────────────────────────────────────────────┐
│ SessionManager.listProjectSessions()                        │
├─────────────────────────────────────────────────────────────┤
│ 1. 硬编码路径:                                              │
│    const projectDir = path.join(                            │
│      os.homedir(),                                          │
│      '.claude/projects',                                    │
│      '-' + projectPath.replace(/\//g, '-')  // 硬编码       │
│    );                                                       │
│                                                             │
│ 2. 读取目录:                                                │
│    const entries = fs.readdirSync(projectDir);              │
│                                                             │
│ 3. 过滤目录（会话 = 目录）:                                 │
│    const sessions = entries.filter(e =>                     │
│      fs.statSync(path.join(projectDir, e)).isDirectory()    │
│    );                                                       │
│                                                             │
│ 4. 返回:                                                    │
│    return sessions.map(sessionId => ({                      │
│      sessionId,                                             │
│      projectPath,                                           │
│      lastModified: stat.mtimeMs                             │
│    }));                                                     │
└─────────────────────────────────────────────────────────────┘

问题:
  ❌ 硬编码路径编码
  ❌ 假设会话 = 目录
  ❌ 无法适配 JSONL
```

#### 改动后流程

```
┌─────────────────────────────────────────────────────────────┐
│         会话列表查询（改动后）                               │
└─────────────────────────────────────────────────────────────┘

GET /sessions?projectPath=...
       │
       ▼
┌─────────────────────────────────────────────────────────────┐
│ SessionManager.listProjectSessions()                        │
├─────────────────────────────────────────────────────────────┤
│ 1. 获取适配器:                                              │
│    const adapter = getDataAdapter()  // ⭐ 新增             │
│                                                             │
│ 2. 通过适配器列出会话:                                      │
│    const sessions = await adapter.listSessions(projectPath) │
│                                                             │
│ 3. 适配器内部处理:                                          │
│                                                             │
│    ClaudeAdapter:                                           │
│      - projectDir = ~/.claude/projects/-Users-...           │
│      - 读取目录                                             │
│      - 过滤目录条目                                         │
│      - 返回 SessionInfo[]                                   │
│                                                             │
│    CodeBuddyAdapter:                                        │
│      - projectDir = ~/.codebuddy/projects/Users-...         │
│      - 读取目录                                             │
│      - 过滤 .jsonl 文件                                     │
│      - 解析文件名 → sessionId                               │
│      - 计算消息数（行数）                                   │
│      - 返回 SessionInfo[] (包含 messageCount)               │
│                                                             │
│ 4. 返回统一结果:                                            │
│    [                                                        │
│      {                                                      │
│        sessionId: string,                                   │
│        projectPath: string,                                 │
│        lastModified: number,                                │
│        messageCount?: number  // CodeBuddy 可提供           │
│      }                                                      │
│    ]                                                        │
└─────────────────────────────────────────────────────────────┘

优势:
  ✅ 统一接口调用
  ✅ 适配器处理差异
  ✅ 支持额外字段 (messageCount)
  ✅ 上层代码无改动
```

---

## 关键代码改动

### 5.1 核心文件改动清单

| 文件路径 | 改动类型 | 改动内容 |
|----------|---------|----------|
| `backend/src/adapters/types.ts` | **新增** | 定义所有接口和数据类型 |
| `backend/src/adapters/ClaudeDataAdapter.ts` | **新增** | Claude Code 适配器实现 |
| `backend/src/adapters/CodeBuddyDataAdapter.ts` | **新增** | CodeBuddy 适配器实现 |
| `backend/src/adapters/AdapterFactory.ts` | **新增** | 工厂模式创建适配器 |
| `backend/src/services/sessionManager.ts` | **重构** | 使用适配器代替硬编码 |
| `backend/src/utils/claudeUtils.ts` | **重构** | 使用适配器读取配置 |
| `backend/src/routes/agents.ts` | **轻微修改** | 传递适配器实例 |
| `backend/src/routes/sessions.ts` | **轻微修改** | 使用适配器列出会话 |
| `backend/src/config/sdkConfig.ts` | **修改** | 添加 `code-buddy` 到 `VALID_ENGINES` |

### 5.2 sessionManager.ts 改动对比

#### 改动前

```typescript
// backend/src/services/sessionManager.ts (改动前)

import * as fs from 'fs-extra';
import * as path from 'path';
import * as os from 'os';

export class SessionManager {
  private sessions: Map<string, ClaudeSession> = new Map();

  async listProjectSessions(projectPath: string) {
    // ❌ 硬编码路径
    const projectDir = path.join(
      os.homedir(),
      '.claude/projects',
      '-' + projectPath.replace(/\//g, '-')
    );

    if (!fs.existsSync(projectDir)) {
      return [];
    }

    // ❌ 假设会话 = 目录
    const entries = fs.readdirSync(projectDir, { withFileTypes: true });
    const sessions = [];

    for (const entry of entries) {
      if (entry.isDirectory()) {
        const sessionDir = path.join(projectDir, entry.name);
        const stat = fs.statSync(sessionDir);

        sessions.push({
          sessionId: entry.name,
          projectPath,
          lastModified: stat.mtimeMs
        });
      }
    }

    return sessions.sort((a, b) => b.lastModified - a.lastModified);
  }

  // ... 其他方法
}
```

#### 改动后

```typescript
// backend/src/services/sessionManager.ts (改动后)

import { getDataAdapter } from '../adapters/AdapterFactory';
import type { IDataAdapter, SessionInfo } from '../adapters/types';

export class SessionManager {
  private sessions: Map<string, ClaudeSession> = new Map();
  private dataAdapter: IDataAdapter;  // ⭐ 新增

  constructor() {
    this.dataAdapter = getDataAdapter();  // ⭐ 新增
    console.log(`📦 SessionManager using ${this.dataAdapter.type} adapter`);
  }

  async listProjectSessions(projectPath: string): Promise<SessionInfo[]> {
    // ✅ 通过适配器获取
    return await this.dataAdapter.listSessions(projectPath);
  }

  async getSessionHistory(projectPath: string, sessionId: string) {
    // ✅ 通过适配器获取
    return await this.dataAdapter.getSessionHistory(projectPath, sessionId);
  }

  async getOrCreateSession(agentId: string, options: any) {
    // ✅ 使用适配器读取配置
    const settings = await this.dataAdapter.getSettings();
    const mcpConfig = await this.dataAdapter.getMcpConfig();

    // ✅ 使用适配器获取项目目录
    const projectDir = this.dataAdapter.getProjectDir(options.cwd || process.cwd());

    // ... 其他逻辑保持不变
  }

  // ... 其他方法
}
```

**改动点**:
- ✅ 新增 `dataAdapter` 属性
- ✅ 构造函数中初始化适配器
- ✅ 所有文件系统操作通过适配器
- ✅ 移除硬编码路径

### 5.3 claudeUtils.ts 改动对比

#### 改动前

```typescript
// backend/src/utils/claudeUtils.ts (改动前 - 简化)

export async function buildQueryOptions(...) {
  const queryOptions: Options = {};

  // ❌ 硬编码读取 settings
  const settingsPath = path.join(os.homedir(), '.claude/settings.json');
  let settings = {};
  if (fs.existsSync(settingsPath)) {
    settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
  }

  // ❌ 硬编码读取 MCP 配置
  const mcpConfigPath = path.join(
    os.homedir(),
    '.config/agentstudio/mcp-server-config.json'
  );
  let mcpConfig = { mcpServers: {} };
  if (fs.existsSync(mcpConfigPath)) {
    mcpConfig = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf-8'));
  }

  // ❌ 硬编码环境变量合并
  queryOptions.env = {
    ...process.env,
    ...settings.env  // 可能不存在
  };

  // ❌ 硬编码 MCP 服务器配置
  if (mcpTools && mcpTools.length > 0) {
    queryOptions.mcpServers = {};
    for (const tool of mcpTools) {
      const serverName = tool.split('__')[1];
      const config = mcpConfig.mcpServers[serverName];
      if (config && config.status === 'active') {
        queryOptions.mcpServers[serverName] = config;
      }
    }
  }

  return queryOptions;
}
```

#### 改动后

```typescript
// backend/src/utils/claudeUtils.ts (改动后 - 简化)

import { getDataAdapter } from '../adapters/AdapterFactory';

export async function buildQueryOptions(...) {
  const queryOptions: Options = {};

  // ✅ 通过适配器获取配置
  const adapter = getDataAdapter();

  // ✅ 统一接口读取 settings
  const settings = await adapter.getSettings();

  // ✅ 统一接口读取 MCP 配置
  const mcpConfig = await adapter.getMcpConfig();

  // ✅ 安全的环境变量合并（settings.env 保证存在）
  queryOptions.env = {
    ...process.env,
    ...settings.env
  };

  // ✅ 优先使用 settings.model（CodeBuddy 支持）
  if (settings.model) {
    queryOptions.model = settings.model;
  }

  // ✅ 统一的 MCP 配置处理
  if (mcpTools && mcpTools.length > 0) {
    queryOptions.mcpServers = {};
    for (const tool of mcpTools) {
      const serverName = tool.split('__')[1];
      const config = mcpConfig.mcpServers[serverName];

      // ✅ status 字段已由适配器统一
      if (config && config.status === 'active') {
        queryOptions.mcpServers[serverName] = config;
      }
    }
  }

  // ✅ 使用适配器获取项目目录
  if (projectPath) {
    queryOptions.cwd = adapter.getProjectDir(projectPath);
  }

  return queryOptions;
}
```

**改动点**:
- ✅ 导入 `getDataAdapter`
- ✅ 使用适配器读取配置
- ✅ 移除硬编码路径
- ✅ 移除字段假设
- ✅ 支持 `settings.model`

### 5.4 sdkConfig.ts 改动

#### 改动前

```typescript
// backend/src/config/sdkConfig.ts (改动前)

export const SDK_ENGINE = process.env.AGENT_SDK || 'claude-code';

export type SdkEngine = 'claude-code' | 'claude-internal' | 'code-buddy';

const SDK_DIR_MAP: Record<SdkEngine, string> = {
  'claude-code': '.claude',
  'claude-internal': '.claude-internal',
  'code-buddy': '.codebuddy'  // 已定义
};

// ❌ code-buddy 不在验证列表中
const VALID_ENGINES: SdkEngine[] = ['claude-code', 'claude-internal'];

if (!VALID_ENGINES.includes(SDK_ENGINE as SdkEngine)) {
  console.warn(`⚠️  Invalid AGENT_SDK="${SDK_ENGINE}", falling back to "claude-code"`);
  process.env.AGENT_SDK = 'claude-code';
}
```

#### 改动后

```typescript
// backend/src/config/sdkConfig.ts (改动后)

export const SDK_ENGINE = process.env.AGENT_SDK || 'claude-code';

export type SdkEngine = 'claude-code' | 'claude-internal' | 'code-buddy';

const SDK_DIR_MAP: Record<SdkEngine, string> = {
  'claude-code': '.claude',
  'claude-internal': '.claude-internal',
  'code-buddy': '.codebuddy'
};

// ✅ 添加 code-buddy 到验证列表
const VALID_ENGINES: SdkEngine[] = ['claude-code', 'claude-internal', 'code-buddy'];

if (!VALID_ENGINES.includes(SDK_ENGINE as SdkEngine)) {
  console.warn(`⚠️  Invalid AGENT_SDK="${SDK_ENGINE}", falling back to "claude-code"`);
  process.env.AGENT_SDK = 'claude-code';
}

// ✅ 新增: 配置文件路径处理
export function getSdkConfigPath(): string {
  if (SDK_ENGINE === 'claude-code') {
    return path.join(os.homedir(), '.claude.json');
  } else if (SDK_ENGINE === 'code-buddy') {
    // CodeBuddy 配置在 SDK 目录内
    return path.join(getSdkDir(), 'settings.json');
  } else {
    return path.join(getSdkDir(), '.claude.json');
  }
}
```

**改动点**:
- ✅ 添加 `'code-buddy'` 到 `VALID_ENGINES`
- ✅ 新增 `getSdkConfigPath()` 处理不同引擎的配置路径

---

## 数据流对比

### 6.1 配置数据流

#### 改动前

```
┌─────────────────────────────────────────────────────────────┐
│              配置数据流（改动前）                            │
└─────────────────────────────────────────────────────────────┘

应用启动
    │
    ▼
硬编码读取文件
    │
    ├─> ~/.claude.json              (numStartups, tips)
    ├─> ~/.claude/settings.json      (env, plugins)
    └─> ~/.config/agentstudio/...    (MCP)
    │
    ▼
直接使用
    │
    ├─> SessionManager
    ├─> AgentStorage
    └─> claudeUtils
    │
    ▼
构建 Options
    │
    └─> Claude SDK

问题:
  ❌ 分散的文件读取
  ❌ 无统一接口
  ❌ 硬编码路径
```

#### 改动后

```
┌─────────────────────────────────────────────────────────────┐
│              配置数据流（改动后）                            │
└─────────────────────────────────────────────────────────────┘

应用启动
    │
    ▼
┌───────────────────┐
│ AdapterFactory    │
│ getDataAdapter()  │
└─────────┬─────────┘
          │
          ├─> AGENT_SDK=claude-code
          │   └─> ClaudeAdapter
          │
          └─> AGENT_SDK=code-buddy
              └─> CodeBuddyAdapter
    │
    ▼
适配器读取配置
    │
    ├─> adapter.getSettings()
    │   ├─ Claude: ~/.claude/settings.json
    │   └─ CodeBuddy: ~/.codebuddy/settings.json
    │
    ├─> adapter.getUserState()
    │   ├─ Claude: ~/.claude.json
    │   └─ CodeBuddy: ~/.codebuddy/user-state.json
    │
    └─> adapter.getMcpConfig()
        ├─ Claude: ~/.config/agentstudio/...
        └─ CodeBuddy: ~/.codebuddy/mcp.json
    │
    ▼
统一数据结构
    │
    ├─> Settings (统一格式)
    ├─> UserState (统一格式)
    └─> McpConfig (统一格式)
    │
    ▼
服务层使用
    │
    ├─> SessionManager
    ├─> AgentStorage
    └─> claudeUtils
    │
    ▼
构建 Options
    │
    └─> Claude SDK / CodeBuddy SDK

优势:
  ✅ 集中的数据访问
  ✅ 统一接口
  ✅ 自动适配
  ✅ 易于扩展
```

### 6.2 会话数据流

#### 改动前

```
┌─────────────────────────────────────────────────────────────┐
│              会话数据流（改动前）                            │
└─────────────────────────────────────────────────────────────┘

用户发送消息
    │
    ▼
SessionManager
    │
    ├─> 硬编码路径: ~/.claude/projects/-{path}/
    │
    └─> ClaudeSession
        │
        └─> query({ prompt, options })
            │
            └─> Claude SDK
                │
                ├─> 自动创建: {sessionId}/
                └─> 内部存储消息
    │
    ▼
SSE 流式响应
    │
    └─> 前端显示

问题:
  ❌ 依赖 SDK 内部实现
  ❌ 消息历史不可见
  ❌ 无法查询历史
```

#### 改动后

```
┌─────────────────────────────────────────────────────────────┐
│              会话数据流（改动后）                            │
└─────────────────────────────────────────────────────────────┘

用户发送消息
    │
    ▼
SessionManager (带适配器)
    │
    ├─> adapter.getProjectDir(path)
    │   ├─ Claude: ~/.claude/projects/-{path}/
    │   └─ CodeBuddy: ~/.codebuddy/projects/{path}/
    │
    └─> ClaudeSession / CodeBuddySession
        │
        └─> query({ prompt, options })
            │
            └─> SDK (统一接口)
                │
                ├─> Claude SDK
                │   └─> 自动创建: {sessionId}/
                │
                └─> CodeBuddy SDK
                    └─> 创建: {sessionId}.jsonl
    │
    ▼
SSE 流式响应
    │
    ├─> 前端显示
    │
    └─> adapter.saveSessionMessage()
        ├─ Claude: SDK 自动保存
        └─ CodeBuddy: 追加到 JSONL
    │
    ▼
历史查询
    │
    └─> adapter.getSessionHistory()
        ├─ Claude: 通过 SDK API
        └─ CodeBuddy: 解析 JSONL

优势:
  ✅ 统一的会话管理
  ✅ 支持历史查询（CodeBuddy）
  ✅ 可扩展存储格式
  ✅ 消息可见可追溯
```

---

## 配置管理对比

### 7.1 环境变量

#### 改动前

```bash
# 无环境变量控制引擎
# 硬编码 Claude Code
```

#### 改动后

```bash
# 支持通过环境变量切换引擎

# 方式 1: 环境变量
export AGENT_SDK=code-buddy
pnpm run dev:backend

# 方式 2: .env 文件
# backend/.env
AGENT_SDK=code-buddy

# 方式 3: 命令行参数
pnpm --filter agentstudio-backend run start -- --sdk=code-buddy
```

### 7.2 配置文件位置

| 配置项 | Claude Code | CodeBuddy | 统一接口 |
|--------|-------------|-----------|----------|
| **全局配置** | `~/.claude.json` | `~/.codebuddy/user-state.json` | `getUserState()` |
| **用户设置** | `~/.claude/settings.json` | `~/.codebuddy/settings.json` | `getSettings()` |
| **MCP 配置** | `~/.config/agentstudio/...` | `~/.codebuddy/mcp.json` | `getMcpConfig()` |
| **项目目录** | `~/.claude/projects/` | `~/.codebuddy/projects/` | `getProjectDir()` |
| **会话存储** | `{sessionId}/` (目录) | `{sessionId}.jsonl` (文件) | `listSessions()` |

### 7.3 配置优先级

```
┌─────────────────────────────────────────────────────────────┐
│              配置优先级（改动后）                            │
└─────────────────────────────────────────────────────────────┘

模型选择:
  请求参数 > 项目配置 > settings.model > provider 配置 > 默认值

环境变量:
  userEnv > settings.env > process.env

权限模式:
  请求参数 > agent.permissionMode > 默认值 'default'

工作目录:
  projectPath > agent.workingDirectory > process.cwd()

MCP 服务器:
  projectMcp > globalMcp > 内置 MCP
```

---

## 实施清单

### 8.1 代码实施

#### 阶段 1: 基础设施（2-3 天）

- [ ] **创建目录结构**
  ```bash
  mkdir -p backend/src/adapters
  mkdir -p backend/src/adapters/__tests__
  ```

- [ ] **定义接口** (`backend/src/adapters/types.ts`)
  - [ ] `IConfigAdapter`
  - [ ] `ISessionAdapter`
  - [ ] `IProjectAdapter`
  - [ ] `IDataAdapter`
  - [ ] 数据类型: `Settings`, `UserState`, `McpConfig`, `SessionInfo`, `Message`

- [ ] **实现 ClaudeDataAdapter** (`backend/src/adapters/ClaudeDataAdapter.ts`)
  - [ ] `getSettings()`
  - [ ] `getUserState()`
  - [ ] `getMcpConfig()`
  - [ ] `saveSettings()`
  - [ ] `listSessions()`
  - [ ] `getSessionHistory()`
  - [ ] `saveSessionMessage()`
  - [ ] `encodeProjectPath()`
  - [ ] `decodeProjectPath()`
  - [ ] `getProjectDir()`
  - [ ] `getSessionDir()`

- [ ] **实现 CodeBuddyDataAdapter** (`backend/src/adapters/CodeBuddyDataAdapter.ts`)
  - [ ] 所有接口方法（同上）
  - [ ] JSONL 解析逻辑
  - [ ] `disabled` ↔ `status` 转换

- [ ] **实现 AdapterFactory** (`backend/src/adapters/AdapterFactory.ts`)
  - [ ] `getDataAdapter()`
  - [ ] `resetDataAdapter()`

#### 阶段 2: 集成（1-2 天）

- [ ] **更新 SessionManager** (`backend/src/services/sessionManager.ts`)
  - [ ] 注入 `dataAdapter`
  - [ ] 替换硬编码路径
  - [ ] 使用 `adapter.listSessions()`
  - [ ] 使用 `adapter.getSessionHistory()`

- [ ] **更新 claudeUtils** (`backend/src/utils/claudeUtils.ts`)
  - [ ] 使用 `adapter.getSettings()`
  - [ ] 使用 `adapter.getMcpConfig()`
  - [ ] 使用 `adapter.getProjectDir()`

- [ ] **更新 sdkConfig** (`backend/src/config/sdkConfig.ts`)
  - [ ] 添加 `'code-buddy'` 到 `VALID_ENGINES`
  - [ ] 实现 `getSdkConfigPath()`

- [ ] **更新 AgentStorage** (`backend/src/services/agentStorage.ts`)
  - [ ] 如果涉及路径操作，使用适配器

#### 阶段 3: 测试（2-3 天）

- [ ] **单元测试**
  - [ ] `ClaudeDataAdapter.test.ts`
    - [ ] 路径编码测试
    - [ ] 配置读取测试
    - [ ] 会话列表测试
  - [ ] `CodeBuddyDataAdapter.test.ts`
    - [ ] 路径编码测试（无前导 -）
    - [ ] JSONL 解析测试
    - [ ] MCP 配置转换测试
  - [ ] `AdapterFactory.test.ts`
    - [ ] 引擎选择测试

- [ ] **集成测试**
  - [ ] 端到端会话创建
  - [ ] 配置读取集成
  - [ ] 会话列表查询

- [ ] **E2E 测试**
  - [ ] Claude Code 引擎完整流程
  - [ ] CodeBuddy 引擎完整流程
  - [ ] 引擎切换测试

#### 阶段 4: 文档（1 天）

- [ ] **更新 CLAUDE.md**
  - [ ] 添加 CodeBuddy 支持说明
  - [ ] 环境变量配置
  - [ ] 切换引擎方法

- [ ] **更新 README.md**
  - [ ] 多引擎支持说明
  - [ ] 配置示例

- [ ] **创建迁移指南**
  - [ ] 从 Claude Code 迁移到 CodeBuddy
  - [ ] 配置映射表

### 8.2 验证清单

- [ ] **功能验证**
  - [ ] 使用 Claude Code 引擎启动
  - [ ] 创建新会话（Claude Code）
  - [ ] 列出会话（Claude Code）
  - [ ] 切换到 CodeBuddy 引擎
  - [ ] 创建新会话（CodeBuddy）
  - [ ] 列出会话（CodeBuddy）
  - [ ] 查询会话历史（CodeBuddy）
  - [ ] 验证 JSONL 格式

- [ ] **配置验证**
  - [ ] 读取 Claude Code 配置
  - [ ] 读取 CodeBuddy 配置
  - [ ] MCP 配置转换
  - [ ] 环境变量合并

- [ ] **性能验证**
  - [ ] JSONL 大文件解析
  - [ ] 会话列表性能
  - [ ] 配置读取缓存

### 8.3 部署清单

- [ ] **环境准备**
  - [ ] 安装依赖
  - [ ] 配置环境变量
  - [ ] 验证 SDK 安装

- [ ] **数据备份**
  - [ ] 备份 `~/.claude/`
  - [ ] 备份 `~/.codebuddy/`
  - [ ] 备份 `~/.config/agentstudio/`

- [ ] **部署步骤**
  - [ ] 合并代码到 main
  - [ ] 构建前后端
  - [ ] 重启服务
  - [ ] 验证功能

- [ ] **回滚准备**
  - [ ] 保留上一版本
  - [ ] 准备回滚脚本
  - [ ] 测试回滚流程

---

## 总结

### 核心改动

1. **新增适配器层** - 统一数据访问接口
2. **支持双引擎** - Claude Code + CodeBuddy
3. **零侵入切换** - 环境变量控制
4. **数据隔离** - 各引擎独立存储

### 架构优势

- ✅ **解耦**: 上层业务逻辑与数据存储分离
- ✅ **扩展**: 易于添加新引擎（如 claude-internal）
- ✅ **维护**: 统一接口，降低维护成本
- ✅ **测试**: 可mock适配器进行单元测试

### 风险控制

| 风险 | 缓解措施 |
|------|----------|
| JSONL 解析性能 | 流式读取 + 缓存 |
| 路径编码错误 | 单元测试覆盖 |
| 配置字段缺失 | 默认值处理 |
| 会话历史不兼容 | 不迁移历史，使用新格式 |

### 预期工期

- **最快**: 6 天
- **正常**: 8 天
- **最慢**: 10 天

---

**文档结束**

> 下一步: 开始实施阶段 1 - 基础设施
> 预计开始: 2026-01-30
> 预计完成: 2026-02-09
