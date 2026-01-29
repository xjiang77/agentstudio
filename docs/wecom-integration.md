# AgentStudio 企业微信集成技术架构

本文档通过苏格拉底式的问答方式，详细解析 AgentStudio 如何与企业微信打通，涵盖网络通信、隧道原理、A2A 协议、安全机制等核心技术点。

## 目录

1. [集成模式概览](#1-集成模式概览)
2. [隧道工作原理](#2-隧道工作原理)
3. [WebSocket 协议细节](#3-websocket-协议细节)
4. [认证与安全机制](#4-认证与安全机制)
5. [多项目隔离机制](#5-多项目隔离机制)
6. [A2A 协议详解](#6-a2a-协议详解)
7. [API Key 管理机制](#7-api-key-管理机制)
8. [隧道服务架构](#8-隧道服务架构)
9. [关键代码位置索引](#9-关键代码位置索引)

---

## 1. 集成模式概览

### 1.1 核心问题

**问**：AgentStudio 运行在本地（`localhost:4936`），企业微信机器人在腾讯云端。云端如何访问本地服务？

**答**：通过 **A2A (Agent-to-Agent) 协议** + **隧道穿透** 实现。

### 1.2 集成架构

```
企业微信机器人 → /ap 命令 → A2A 端点 → 隧道 → AgentStudio Agent
```

### 1.3 完整数据流

```
┌─────────────────────────────────────────────────────────────┐
│           企业微信集成完整数据流                            │
└─────────────────────────────────────────────────────────────┘

1. 用户在 AgentStudio 的 "A2A 管理" → "IM 接入" 标签页
   ↓
2. 点击 "生成接入命令" → 自动创建 API 密钥 + 生成命令
   ↓
3. 复制命令到企业微信机器人聊天执行
   命令格式: /ap {项目名} {A2A端点URL} --api-key {密钥}
   ↓
4. 企业微信机器人配置完成，建立与 AgentStudio 的连接
   ↓
5. 用户在企业微信中发消息 → 机器人调用 A2A 端点
   POST /a2a/{a2aAgentId}/messages
   ↓
6. AgentStudio 处理请求，返回 Agent 响应
```

---

## 2. 隧道工作原理

### 2.1 为什么需要隧道？

**场景**：AgentStudio 运行在本地 `localhost:4936`，但：
- `localhost` 只对本机可见
- 本地电脑通常在 NAT/防火墙后面，没有公网 IP

**解决方案**：使用隧道服务作为中间人。

### 2.2 隧道连接方向

**关键洞察**：本地主动连接到隧道服务器（WebSocket 长连接），而非服务器连接本地。

```typescript
// tunnelService.ts:280-298
const targetUrl = `http://localhost:${this.localPort}`;  // 本地服务
const wsUrl = getWebSocketUrl(this.config.serverUrl);    // 隧道服务器

this.client = new TunnelClient({
  serverUrl: wsUrl,        // wss://agentstudio.woa.com/ws/tunnel
  token: this.config.token,
  targetUrl,               // http://localhost:4936
});
```

### 2.3 网络拓扑

```
                         公网（互联网）
    ┌──────────────────────────────────────────────────────────┐
    │                                                      │
    │   ┌──────────────┐        ┌──────────────────────┐   │
    │   │ 企业微信机器人 │        │ 隧道服务器            │   │
    │   │ (腾讯云端)    │        │ agentstudio.woa.com │   │
    │   └──────┬───────┘        └──────────┬───────────┘   │
    │          │                           │               │
    │          │ ① HTTP 请求               │               │
    │          │ POST /a2a/.../messages    │               │
    │          │                           │               │
    │          └───────────────────────────┘               │
    │                      ▲                               │
    │                      │ ② 请求通过 WebSocket 转发      │
    │                      │                               │
    └──────────────────────┼───────────────────────────────┘
                           │
    ═══════════════════════╪════════════════════════════════  (NAT/防火墙)
                           │
                    ┌──────┴───────┐
                    │ 你的电脑      │
                    │              │
                    │  ┌────────┐  │
                    │  │TunnelClient │  ③ 主动建立 WebSocket 连接
                    │  └────┬───┘  │
                    │       │      │
                    │  ┌────▼───┐  │
                    │  │AgentStudio│  ④ 处理请求，返回响应
                    │  │:4936   │  │
                    │  └────────┘  │
                    └──────────────┘
```

---

## 3. WebSocket 协议细节

### 3.1 为什么用 WebSocket？

WebSocket 允许**双向通信**，且连接由客户端（本地电脑）发起后**保持打开**，可以穿透 NAT。

### 3.2 HTTP-over-WebSocket 封装原理

```
┌────────────────────────────────────────────────────────────────────────────┐
│                    tunely HTTP-over-WebSocket 协议                          │
└────────────────────────────────────────────────────────────────────────────┘

1. 建立连接阶段
   ┌──────────────┐         WebSocket Handshake          ┌──────────────────┐
   │ TunnelClient │ ──────────────────────────────────▶ │ Tunnel Server    │
   │ (本地)       │     wss://agentstudio.woa.com/ws/tunnel │ (公网)           │
   └──────────────┘     Header: Authorization: Bearer {token} └──────────────────┘
                              │
                              ▼
                        服务器验证 Token
                        分配域名: my-dev.agentstudio.woa.com
                              │
                              ▼
                        触发 onConnect(domain)


2. 请求转发阶段（当企微机器人发送请求时）

   ┌───────────┐        HTTP POST              ┌──────────────────┐
   │ 企微机器人 │ ────────────────────────────▶ │ Tunnel Server    │
   └───────────┘  POST /a2a/.../messages       └────────┬─────────┘
                  Authorization: Bearer {apiKey}        │
                                                        │ ② 封装成 WebSocket 消息
                                                        │
   ┌──────────────────────────────────────────────────────────────────────┐
   │  WebSocket Message (JSON)                                           │
   │  {                                                                   │
   │    "requestId": "req-123",                                           │
   │    "method": "POST",                                                 │
   │    "path": "/a2a/{agentId}/messages",                                │
   │    "headers": { "Authorization": "Bearer xxx", ... },                │
   │    "body": "{\"message\": \"用户消息\"}"                              │
   │  }                                                                   │
   └──────────────────────────────────────────────────────────────────────┘
                                                        │
                                                        ▼
   ┌──────────────┐     ③ 通过 WebSocket 发送          ┌──────────────────┐
   │ TunnelClient │ ◀─────────────────────────────── │ Tunnel Server    │
   └──────────────┘                                   └──────────────────┘
          │
          │ ④ 解封装，转发到本地服务
          │
          ▼
   ┌──────────────┐     HTTP POST
   │ AgentStudio  │ ◀─── POST http://localhost:4936/a2a/.../messages
   │ :4936        │
   └──────────────┘
```

### 3.3 关键配置参数

```typescript
// tunnelService.ts:290-297
const clientConfig: TunnelClientConfig = {
  serverUrl: wsUrl,                    // WebSocket 服务器地址
  token: this.config.token,            // 身份认证 Token
  targetUrl,                           // 转发目标: http://localhost:4936
  reconnectInterval: 5000,             // 断线重连间隔: 5秒
  maxReconnectAttempts: 0,             // 无限重试
  requestTimeout: 300000,              // 请求超时: 5分钟（AI 响应可能很慢）
};
```

---

## 4. 认证与安全机制

### 4.1 两层认证体系

系统有**两层独立的认证**：

#### 第一层：隧道连接认证（Tunnel Token）

```typescript
// 隧道服务器验证 TunnelClient 的身份
const clientConfig = {
  token: this.config.token,  // 由隧道服务器分配的唯一 Token
};
```

**目的**：确保只有授权的客户端能建立隧道连接。

#### 第二层：API 调用认证（API Key）

```typescript
// ProjectA2AModal.tsx:1226-1227
const command = `/ap ${project.name} ${a2aEndpoint} --api-key ${apiKey}`;
```

**目的**：确保只有持有 API Key 的调用方能访问你的 Agent。

### 4.2 安全架构图

```
                    ┌─────────────────────────┐
                    │      隧道服务器          │
                    │  agentstudio.woa.com   │
                    └────────────┬────────────┘
                                 │
           ┌─────────────────────┴─────────────────────┐
           │                                           │
    第一层安全                                    第二层安全
    (隧道连接)                                   (API 调用)
           │                                           │
    ┌──────▼──────┐                            ┌───────▼───────┐
    │ Tunnel Token │                            │   API Key    │
    │              │                            │              │
    │ • 一次性分配 │                            │ • 可创建多个 │
    │ • 绑定域名   │                            │ • 可随时撤销 │
    │ • 本地保存   │                            │ • 有使用记录 │
    └──────────────┘                            └───────────────┘
           │                                           │
    验证：隧道客户端                              验证：请求调用方
    是否有权建立连接                              是否有权调用 Agent
```

---

## 5. 多项目隔离机制

### 5.1 核心问题

同一隧道，多个项目，如何隔离？

### 5.2 通过 A2A Agent ID 路由

```typescript
// agentMappingService.ts
export interface AgentMapping {
    a2aAgentId: string;        // UUID v4
    projectId: string;         // 内部项目标识符
    agentType: string;         // Agent 类型
    workingDirectory: string;  // 项目目录
    createdAt: string;
    lastAccessedAt: string;
}
```

### 5.3 路由流程

```
                    ┌─────────────────────────────────────┐
                    │          统一入口                    │
                    │  https://my-dev.agentstudio.woa.com │
                    └──────────────────┬──────────────────┘
                                       │
                    ┌──────────────────▼──────────────────┐
                    │         A2A 路由层                   │
                    │                                     │
                    │  /a2a/:a2aAgentId/messages          │
                    │                                     │
                    │  从 URL 提取 a2aAgentId             │
                    └──────────────────┬──────────────────┘
                                       │
                    ┌──────────────────▼──────────────────┐
                    │     Agent Mapping Registry          │
                    │                                     │
                    │  resolveA2AId(a2aAgentId)           │
                    │  → { projectId, agentType,          │
                    │      workingDirectory }             │
                    └──────────────────┬──────────────────┘
                                       │
              ┌────────────────────────┴────────────────────────┐
              │                                                  │
    ┌─────────▼─────────┐                            ┌─────────▼─────────┐
    │     Project A     │                            │     Project B     │
    │                   │                            │                   │
    │ a2aAgentId:       │                            │ a2aAgentId:       │
    │ f47ac10b-58cc...  │                            │ 8b4f2c3d-1234...  │
    └───────────────────┘                            └───────────────────┘
```

**双重隔离**：
1. **URL 隔离**：不同 a2aAgentId 对应不同项目
2. **API Key 隔离**：每个项目有独立的 API Key，不能跨项目使用

---

## 6. A2A 协议详解

### 6.1 A2A 端点一览

| 端点 | 方法 | 用途 |
|------|------|------|
| `/.well-known/agent-card.json` | GET | Agent 发现（返回能力描述） |
| `/messages` | POST | 同步消息（立即返回响应） |
| `/tasks` | POST | 创建异步任务 |
| `/tasks/:taskId` | GET | 查询任务状态 |
| `/tasks/:taskId` | DELETE | 取消任务 |

### 6.2 Agent Card（能力声明）

```typescript
// types/a2a.ts:51-73
export interface AgentCard {
  name: string;           // "myproject (claude code)"
  description: string;    // Agent 功能描述
  version: string;        // "1.0.0"
  url: string;            // "https://xxx/a2a/{a2aAgentId}"
  skills: Skill[];        // Agent 支持的技能列表
  securitySchemes: SecurityScheme[];
  context: {
    a2aAgentId: string;
    projectId: string;
    projectName: string;
    workingDirectory: string;
    agentType: string;
    agentCategory: 'builtin' | 'subagent';
  };
}
```

### 6.3 同步消息请求/响应

```typescript
// 请求 POST /a2a/:a2aAgentId/messages
export interface A2AMessageRequest {
  message: string;                      // 用户消息
  context?: Record<string, unknown>;    // 附加上下文
  sessionId?: string;                   // 会话 ID（用于多轮对话）
}

// 响应
export interface A2AMessageResponse {
  response: string;                     // Agent 回复
  sessionId?: string;                   // 会话 ID
  metadata?: {
    processingTimeMs?: number;
    tokensUsed?: number;
  };
}
```

### 6.4 会话管理：两种模式

```typescript
// sessionMode='new': 每次都是新会话（无状态）
// sessionMode='reuse': 复用会话（有状态多轮对话）
```

---

## 7. API Key 管理机制

### 7.1 双重加密策略

```
                        生成密钥时
                            │
             ┌──────────────┴──────────────┐
             │                             │
             ▼                             ▼
      ┌──────────────┐             ┌──────────────┐
      │   bcrypt     │             │  AES-256-GCM │
      │   哈希       │             │  加密        │
      └──────┬───────┘             └──────┬───────┘
             │                             │
             ▼                             ▼
      ┌──────────────┐             ┌──────────────┐
      │   keyHash    │             │ encryptedKey │
      │ 用于验证     │             │ 用于显示     │
      │ 不可逆推导   │             │ 可解密还原   │
      └──────────────┘             └──────────────┘
```

### 7.2 密钥格式

```typescript
// 密钥格式: agt_proj_{projectIdHash}_{random}
// 示例: agt_proj_a1b2c3d4_e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0
const key = `agt_proj_${projectIdHash}_${random}`;
```

### 7.3 bcrypt 哈希（用于验证）

```typescript
const SALT_ROUNDS = 10;  // 约 100ms 计算时间，防暴力破解

const hashKey = async (key: string): Promise<string> => {
  return bcrypt.hash(key, SALT_ROUNDS);
};
```

**为什么用 bcrypt？**
- **自动加盐**：每次哈希结果不同，彩虹表攻击无效
- **可调慢速**：SALT_ROUNDS 控制计算成本，防暴力破解

### 7.4 AES-256-GCM 加密（用于显示）

```typescript
const ENCRYPTION_KEY = crypto.createHash('sha256')
  .update(process.env.API_KEY_ENCRYPTION_SECRET || 'default-secret')
  .digest();

function encryptKey(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  // ... 返回格式: iv:authTag:encrypted
}
```

### 7.5 密钥轮换机制

```typescript
export async function rotateApiKey(
  projectId: string,
  oldKeyId: string,
  description: string,
  gracePeriodMs = 5 * 60 * 1000  // 默认 5 分钟宽限期
) {
  // 1. 生成新密钥
  const newKey = await generateApiKey(projectId, description);

  // 2. 宽限期后撤销旧密钥
  setTimeout(async () => {
    await revokeApiKey(projectId, oldKeyId);
  }, gracePeriodMs);

  return { ...newKey, oldKeyId };
}
```

### 7.6 存储结构

```typescript
// 存储路径: {projectPath}/.a2a/api-keys.json
interface A2AApiKeyRegistry {
  version: "1.0.0",
  keys: [
    {
      id: "uuid-key-1",
      projectId: "/Users/you/project",
      keyHash: "$2b$10$...",           // bcrypt 哈希
      encryptedKey: "iv:tag:cipher",   // AES-256-GCM 加密
      description: "企微调用",
      createdAt: "2024-01-01T00:00:00Z",
      lastUsedAt: "2024-01-15T12:30:00Z",
    }
  ]
}
```

---

## 8. 隧道服务架构

### 8.1 组件归属

| 组件 | 归属 | 说明 |
|------|------|------|
| `agentstudio.woa.com` | 腾讯内部 | 隧道服务器 |
| `tunely` npm 包 | 腾讯内部 | WebSocket 隧道客户端 |
| `tunnelService.ts` | **本项目** | 客户端封装和配置管理 |
| `/settings/tunnel` 页面 | **本项目** | 前端配置界面 |
| Cloudflare Tunnel 集成 | **本项目** | 备选隧道方案 |

### 8.2 架构分层

```
┌──────────────────────────────────────────────────────────────────┐
│                    不属于本项目                                   │
│                                                                  │
│   ┌────────────────────────────────────────────────────────┐     │
│   │         隧道服务器 (Tunnel Server)                      │     │
│   │         agentstudio.woa.com                            │     │
│   │                                                        │     │
│   │  • 维护 WebSocket 连接池                                │     │
│   │  • 接收外部 HTTP 请求                                   │     │
│   │  • 分配子域名                                          │     │
│   │  • 管理 Tunnel Token                                   │     │
│   └────────────────────────────────────────────────────────┘     │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│                    本项目 (AgentStudio)                          │
│                                                                  │
│   ┌────────────────────────────────────────────────────────┐     │
│   │         tunnelService.ts                               │     │
│   │  • 封装 tunely 库                                       │     │
│   │  • 配置持久化                                           │     │
│   │  • 健康检查                                             │     │
│   │  • 自动重连策略                                         │     │
│   └────────────────────────────────────────────────────────┘     │
└──────────────────────────────────────────────────────────────────┘
```

### 8.3 备选方案：Cloudflare Tunnel

本项目也支持 Cloudflare Tunnel 作为备选方案：

```typescript
// cloudflareTunnel.ts
const command = [
  'python3', scriptPath,
  '--api-token', config.apiToken,
  '--account-id', config.accountId,
  '--action', 'quick',
];
```

---

## 9. 关键代码位置索引

| 模块 | 文件路径 | 功能 |
|------|---------|------|
| **隧道服务** | `backend/src/services/tunnelService.ts` | WebSocket 隧道客户端管理 |
| **通知渠道接口** | `backend/src/services/askUserQuestion/notificationChannel.ts` | 定义 NotificationChannel 接口 |
| **Slack 实现** | `backend/src/services/askUserQuestion/slackNotificationChannel.ts` | Slack 通知渠道实现 |
| **A2A 路由** | `backend/src/routes/a2a.ts` | A2A 协议 HTTP 端点 |
| **A2A 认证** | `backend/src/middleware/a2aAuth.ts` | API Key 验证中间件 |
| **API Key 服务** | `backend/src/services/a2a/apiKeyService.ts` | 密钥生成、验证、轮换 |
| **Agent 映射** | `backend/src/services/a2a/agentMappingService.ts` | a2aAgentId ↔ 项目映射 |
| **A2A 类型定义** | `backend/src/types/a2a.ts` | TypeScript 接口定义 |
| **前端 IM 接入** | `frontend/src/components/ProjectA2AModal.tsx` | 企微接入命令生成 UI |
| **隧道设置页** | `frontend/src/pages/settings/WebSocketTunnelPage.tsx` | 隧道配置 UI |
| **网络信息路由** | `backend/src/routes/network.ts` | 获取隧道/网络状态 |

---

## 10. 技术栈总览

```
┌──────────────────────┐
│    企业微信群         │   用户交互层
│    @机器人 "帮我..."  │
└──────────┬───────────┘
           │
┌──────────▼───────────┐
│    企微机器人服务     │   消息转发层
│    /ap 命令配置       │   （腾讯云/企业服务器）
└──────────┬───────────┘
           │ HTTP POST
┌──────────▼───────────┐
│    隧道服务器         │   网络穿透层
│    agentstudio.woa.com│   tunely / Cloudflare
└──────────┬───────────┘
           │ WebSocket
┌──────────▼───────────┐
│    TunnelClient       │   本地代理层
│    tunely 库          │
└──────────┬───────────┘
           │ HTTP
┌──────────▼───────────┐
│    A2A 路由层         │   认证与路由
│    /a2a/:a2aAgentId   │   API Key 验证
│    agentMappingService│   项目隔离
└──────────┬───────────┘
           │
┌──────────▼───────────┐
│    Agent 执行层       │   业务逻辑
│    AgentStorage       │   加载 Agent 配置
│    Claude SDK         │   调用 Claude API
│    MCP Tools          │   工具执行
└──────────────────────┘
```

---

## 11. 安全最佳实践

1. **设置加密密钥环境变量**（不要用默认值）：
   ```bash
   export API_KEY_ENCRYPTION_SECRET="your-strong-random-secret"
   ```

2. **定期轮换 API Key**（建议每 90 天）

3. **监控 lastUsedAt**，发现长期未使用的密钥应撤销

4. **失败认证日志应接入安全监控系统**

---

*本文档生成于 2026-01-29，基于 AgentStudio 代码库分析*
