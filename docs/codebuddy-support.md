AgentStudio 通用 Agent SDK 集成架构
版本: v2.0 (Universal Architecture)
状态: Design
文档日期: 2026-01-29
目标: 支持任意 Agent SDK 的可插拔接入

1. 设计原则
1.1 核心目标

┌─────────────────────────────────────────────────────────────────┐
│                    通用 SDK 集成架构目标                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  🔌 插件化设计      新 SDK 接入无需修改现有代码                    │
│  📦 统一接口层      不同 SDK 对外暴露一致的 API                    │
│  🔄 运行时切换      支持动态切换 SDK 引擎                         │
│  🧪 独立测试        各 SDK 适配器可独立测试                       │
│  📊 可观测性        统一的 metrics 和 logging                     │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘

1.2 抽象层次

┌─────────────────────────────────────────────────────────────────┐
│                     架构分层图                                    │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Layer 4: 业务层 (Business)                                      │
│  ├─ routes/sessions.ts        会话管理 HTTP 接口                  │
│  ├─ routes/agents.ts          Agent 管理接口                      │
│  └─ services/...              业务服务层                          │
│                                                                  │
│  Layer 3: SDK 抽象层 (SDK Abstraction) ⭐ 新增                    │
│  ├─ sdk-core/SDKRegistry.ts   SDK 注册中心                        │
│  ├─ sdk-core/SDKAdapter.ts    适配器接口定义                      │
│  └─ sdk-core/UnifiedTypes.ts  统一数据类型                        │
│                                                                  │
│  Layer 2: SDK 适配层 (SDK Adapters)                              │
│  ├─ adapters/ClaudeAdapter.ts    Claude SDK 适配器                │
│  ├─ adapters/CodeBuddyAdapter.ts CodeBuddy SDK 适配器 ⭐          │
│  ├─ adapters/CursorAdapter.ts    Cursor SDK 适配器 (预留)         │
│  └─ adapters/...                 更多 SDK...                      │
│                                                                  │
│  Layer 1: 配置层 (Configuration)                                 │
│  ├─ config/sdkRegistry.ts     SDK 元数据注册                      │
│  └─ config/sdkFactory.ts      SDK 适配器工厂                      │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘


2. 核心抽象设计
2.1 SDK 适配器接口

// backend/src/sdk-core/types.ts

import { EventEmitter } from 'events';

/**
 * SDK 引擎标识
 */
export type SdkEngine = 
  | 'claude-code' 
  | 'claude-internal' 
  | 'codebuddy'
  | 'cursor'        // 预留
  | 'copilot'       // 预留
  | string;         // 支持自定义 SDK

/**
 * SDK 能力声明
 */
export interface SDKCapabilities {
  supportsStreaming: boolean;        // 是否支持流式响应
  supportsSessionHistory: boolean;   // 是否支持会话历史
  supportsSubAgents: boolean;        // 是否支持子 Agent
  supportsMCP: boolean;              // 是否支持 MCP
  supportsTools: boolean;            // 是否支持工具调用
  messageFormat: 'jsonl' | 'sqlite' | 'api'; // 消息存储格式
}

/**
 * SDK 元数据
 */
export interface SDKMetadata {
  id: SdkEngine;
  name: string;
  version: string;
  description: string;
  homepage?: string;
  capabilities: SDKCapabilities;
  configFiles: {
    settings?: string;      // 配置文件路径（相对 SDK 目录）
    mcp?: string;
    userState?: string;
  };
  directory: {
    root: string;           // SDK 根目录名（如 .claude）
    projects: string;       // 项目数据子目录
    sessions: string;       // 会话文件扩展名（如 .jsonl）
  };
}

/**
 * 项目路径编码器
 * 不同 SDK 对项目路径的编码方式不同
 */
export interface PathEncoder {
  encode(projectPath: string): string;
  decode(encodedPath: string): string;
}

/**
 * 消息格式转换器
 * 将 SDK 特定的消息格式转换为统一格式
 */
export interface MessageTransformer<T = any> {
  fromSDKFormat(rawMessage: T): UnifiedMessage;
  toSDKFormat(message: UnifiedMessage): T;
  detectFormat(rawMessage: T): boolean;  // 检测是否为该 SDK 格式
}

/**
 * 配置读取器
 */
export interface ConfigReader<T = any> {
  readSettings(): Promise<UnifiedSettings>;
  readUserState(): Promise<UnifiedUserState>;
  readMCPConfig(): Promise<UnifiedMCPConfig>;
  writeSettings(settings: UnifiedSettings): Promise<void>;
}

/**
 * 会话历史读取器
 */
export interface SessionReader {
  listSessions(projectPath: string): Promise<UnifiedSessionInfo[]>;
  readSessionHistory(
    projectPath: string, 
    sessionId: string,
    options?: SessionReadOptions
  ): Promise<UnifiedSessionHistory>;
  sessionExists(projectPath: string, sessionId: string): boolean;
}

/**
 * 统一的 SDK 适配器接口
 * 所有 SDK 适配器必须实现此接口
 */
export interface ISDKAdapter extends 
  PathEncoder, 
  MessageTransformer, 
  ConfigReader, 
  SessionReader {
  
  readonly metadata: SDKMetadata;
  readonly rootDir: string;

  // 生命周期
  initialize(): Promise<void>;
  healthCheck(): Promise<HealthStatus>;
  dispose(): Promise<void>;

  // 事件
  getEventEmitter(): EventEmitter;
}

/**
 * 适配器工厂函数类型
 */
export type AdapterFactory = () => ISDKAdapter;

/**
 * 适配器注册信息
 */
export interface AdapterRegistration {
  metadata: SDKMetadata;
  factory: AdapterFactory;
}

2.2 统一数据类型

// backend/src/sdk-core/UnifiedTypes.ts

/**
 * 统一的消息类型
 * 所有 SDK 的消息都转换为此格式
 */
export interface UnifiedMessage {
  id: string;
  type: 'user' | 'assistant' | 'system' | 'tool_use' | 'tool_result' | 'thinking' | 'summary';
  role?: 'user' | 'assistant';
  
  // 内容 - 统一为块数组格式
  content: ContentBlock[];
  
  // 元数据
  timestamp: number;
  sessionId: string;
  parentId?: string;
  
  // 工具调用相关
  toolCall?: {
    id: string;
    name: string;
    input: any;
  };
  
  // 工具结果相关
  toolResult?: {
    toolCallId: string;
    content: string;
    isError: boolean;
  };
  
  // 原始 SDK 特定数据（透传，用于调试）
  raw?: any;
}

/**
 * 内容块类型
 */
export type ContentBlock =
  | TextContentBlock
  | ImageContentBlock
  | ToolUseContentBlock
  | ToolResultContentBlock
  | ThinkingContentBlock;

export interface TextContentBlock {
  type: 'text';
  text: string;
}

export interface ImageContentBlock {
  type: 'image';
  url?: string;
  base64?: string;
  mimeType?: string;
}

export interface ToolUseContentBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: any;
}

export interface ToolResultContentBlock {
  type: 'tool_result';
  toolUseId: string;
  content: string;
  isError: boolean;
}

export interface ThinkingContentBlock {
  type: 'thinking';
  thinking: string;
  signature?: string;
}

/**
 * 统一设置类型
 */
export interface UnifiedSettings {
  model?: string;
  env: Record<string, string>;
  enabledPlugins: string[];
  trustedDirectories: string[];
  
  // SDK 特定设置（透传）
  raw?: any;
}

/**
 * 统一用户状态
 */
export interface UnifiedUserState {
  numStartups: number;
  tipShowHistory: Record<string, {
    count: number;
    lastShown: number;
  }>;
  lastTipShown?: string;
  
  // SDK 特定状态
  raw?: any;
}

/**
 * 统一 MCP 配置
 */
export interface UnifiedMCPConfig {
  servers: Array<{
    name: string;
    type: 'stdio' | 'http' | 'sse';
    url?: string;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    headers?: Record<string, string>;
    status: 'active' | 'inactive';
  }>;
}

/**
 * 统一会话信息
 */
export interface UnifiedSessionInfo {
  id: string;
  title: string;
  createdAt: string;
  lastUpdated: string;
  messageCount: number;
  projectPath: string;
}

/**
 * 统一会话历史
 */
export interface UnifiedSessionHistory {
  sessionId: string;
  messages: UnifiedMessage[];
  total: number;
  hasMore: boolean;
}

/**
 * 会话读取选项
 */
export interface SessionReadOptions {
  limit?: number;
  offset?: number;
  reverse?: boolean;
}

/**
 * 健康状态
 */
export interface HealthStatus {
  healthy: boolean;
  message?: string;
  details?: Record<string, any>;
}


3. SDK 注册中心
3.1 注册中心实现

// backend/src/sdk-core/SDKRegistry.ts

import { ISDKAdapter, AdapterRegistration, SdkEngine, SDKMetadata } from './types';

/**
 * SDK 注册中心
 * 管理所有可用的 SDK 适配器
 */
export class SDKRegistry {
  private static instance: SDKRegistry;
  private adapters: Map<SdkEngine, AdapterRegistration> = new Map();
  private activeAdapter: ISDKAdapter | null = null;
  private currentEngine: SdkEngine | null = null;

  private constructor() {}

  static getInstance(): SDKRegistry {
    if (!SDKRegistry.instance) {
      SDKRegistry.instance = new SDKRegistry();
    }
    return SDKRegistry.instance;
  }

  /**
   * 注册 SDK 适配器
   */
  register(registration: AdapterRegistration): void {
    const { id } = registration.metadata;
    
    if (this.adapters.has(id)) {
      console.warn(`SDK adapter "${id}" is already registered, overwriting...`);
    }
    
    this.adapters.set(id, registration);
    console.log(`✅ Registered SDK adapter: ${id}`);
  }

  /**
   * 注销 SDK 适配器
   */
  unregister(id: SdkEngine): void {
    if (this.activeAdapter?.metadata.id === id) {
      throw new Error(`Cannot unregister active SDK adapter: ${id}`);
    }
    this.adapters.delete(id);
    console.log(`🗑️  Unregistered SDK adapter: ${id}`);
  }

  /**
   * 获取所有注册的 SDK 元数据
   */
  getAllSDKs(): SDKMetadata[] {
    return Array.from(this.adapters.values()).map(r => r.metadata);
  }

  /**
   * 获取特定 SDK 元数据
   */
  getSDKMetadata(id: SdkEngine): SDKMetadata | undefined {
    return this.adapters.get(id)?.metadata;
  }

  /**
   * 检查 SDK 是否已注册
   */
  hasSDK(id: SdkEngine): boolean {
    return this.adapters.has(id);
  }

  /**
   * 初始化并激活指定 SDK
   */
  async activate(id: SdkEngine): Promise<ISDKAdapter> {
    const registration = this.adapters.get(id);
    
    if (!registration) {
      throw new Error(`SDK adapter "${id}" is not registered`);
    }

    // 如果当前已激活其他 SDK，先释放
    if (this.activeAdapter && this.currentEngine !== id) {
      await this.activeAdapter.dispose();
    }

    // 创建并初始化新适配器
    const adapter = registration.factory();
    await adapter.initialize();
    
    this.activeAdapter = adapter;
    this.currentEngine = id;
    
    console.log(`🚀 Activated SDK adapter: ${id}`);
    return adapter;
  }

  /**
   * 获取当前激活的适配器
   */
  getActiveAdapter(): ISDKAdapter {
    if (!this.activeAdapter) {
      throw new Error('No SDK adapter is currently active');
    }
    return this.activeAdapter;
  }

  /**
   * 获取当前激活的 SDK ID
   */
  getCurrentEngine(): SdkEngine | null {
    return this.currentEngine;
  }

  /**
   * 释放当前适配器
   */
  async deactivate(): Promise<void> {
    if (this.activeAdapter) {
      await this.activeAdapter.dispose();
      console.log(`🛑 Deactivated SDK adapter: ${this.currentEngine}`);
      this.activeAdapter = null;
      this.currentEngine = null;
    }
  }
}

3.2 适配器基类

// backend/src/sdk-core/BaseAdapter.ts

import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  ISDKAdapter,
  SDKMetadata,
  UnifiedMessage,
  UnifiedSettings,
  UnifiedUserState,
  UnifiedMCPConfig,
  UnifiedSessionInfo,
  UnifiedSessionHistory,
  SessionReadOptions,
  HealthStatus,
  ContentBlock
} from './types';

/**
 * SDK 适配器基类
 * 提供通用的文件系统操作和缓存机制
 */
export abstract class BaseAdapter implements ISDKAdapter {
  readonly metadata: SDKMetadata;
  readonly rootDir: string;
  protected eventEmitter: EventEmitter;
  protected cache: Map<string, any> = new Map();

  constructor(metadata: SDKMetadata) {
    this.metadata = metadata;
    this.rootDir = path.join(os.homedir(), metadata.directory.root);
    this.eventEmitter = new EventEmitter();
  }

  // ==================== 生命周期 ====================

  async initialize(): Promise<void> {
    // 确保根目录存在
    if (!fs.existsSync(this.rootDir)) {
      fs.mkdirSync(this.rootDir, { recursive: true });
    }
    
    // 确保项目目录存在
    const projectsDir = path.join(this.rootDir, this.metadata.directory.projects);
    if (!fs.existsSync(projectsDir)) {
      fs.mkdirSync(projectsDir, { recursive: true });
    }

    console.log(`[${this.metadata.id}] Adapter initialized: ${this.rootDir}`);
  }

  async healthCheck(): Promise<HealthStatus> {
    try {
      // 检查根目录可访问
      fs.accessSync(this.rootDir, fs.constants.R_OK | fs.constants.W_OK);
      
      return {
        healthy: true,
        message: `${this.metadata.name} is healthy`,
        details: { rootDir: this.rootDir }
      };
    } catch (error) {
      return {
        healthy: false,
        message: error instanceof Error ? error.message : 'Unknown error',
        details: { rootDir: this.rootDir }
      };
    }
  }

  async dispose(): Promise<void> {
    this.cache.clear();
    this.eventEmitter.removeAllListeners();
    console.log(`[${this.metadata.id}] Adapter disposed`);
  }

  getEventEmitter(): EventEmitter {
    return this.eventEmitter;
  }

  // ==================== 路径编码 (子类必须实现) ====================

  abstract encode(projectPath: string): string;
  abstract decode(encodedPath: string): string;

  /**
   * 获取项目的完整数据目录
   */
  protected getProjectDataDir(projectPath: string): string {
    const encoded = this.encode(projectPath);
    return path.join(this.rootDir, this.metadata.directory.projects, encoded);
  }

  /**
   * 获取会话文件的完整路径
   */
  protected getSessionFilePath(projectPath: string, sessionId: string): string {
    const projectDir = this.getProjectDataDir(projectPath);
    return path.join(projectDir, `${sessionId}.${this.metadata.directory.sessions}`);
  }

  // ==================== 消息转换 (子类必须实现) ====================

  abstract fromSDKFormat(rawMessage: any): UnifiedMessage;
  abstract toSDKFormat(message: UnifiedMessage): any;
  abstract detectFormat(rawMessage: any): boolean;

  // ==================== 配置读取 (子类必须实现) ====================

  abstract readSettings(): Promise<UnifiedSettings>;
  abstract readUserState(): Promise<UnifiedUserState>;
  abstract readMCPConfig(): Promise<UnifiedMCPConfig>;
  abstract writeSettings(settings: UnifiedSettings): Promise<void>;

  // ==================== 会话读取 (子类必须实现) ====================

  abstract listSessions(projectPath: string): Promise<UnifiedSessionInfo[]>;
  abstract readSessionHistory(
    projectPath: string,
    sessionId: string,
    options?: SessionReadOptions
  ): Promise<UnifiedSessionHistory>;

  /**
   * 检查会话是否存在
   * 基类提供默认实现，子类可覆盖
   */
  sessionExists(projectPath: string, sessionId: string): boolean {
    const sessionFile = this.getSessionFilePath(projectPath, sessionId);
    return fs.existsSync(sessionFile);
  }

  // ==================== 工具方法 ====================

  /**
   * 读取 JSONL 文件
   */
  protected readJSONL<T>(filePath: string): T[] {
    if (!fs.existsSync(filePath)) {
      return [];
    }

    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.trim().split('\n').filter(line => line.trim());
    
    return lines.map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        console.error(`[${this.metadata.id}] Failed to parse JSONL line ${index + 1}:`, error);
        return null;
      }
    }).filter((item): item is T => item !== null);
  }

  /**
   * 安全读取 JSON 文件
   */
  protected readJSON<T>(filePath: string, defaultValue: T): T {
    if (!fs.existsSync(filePath)) {
      return defaultValue;
    }

    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(content);
    } catch (error) {
      console.error(`[${this.metadata.id}] Failed to read JSON:`, error);
      return defaultValue;
    }
  }

  /**
   * 获取文件行数
   */
  protected getLineCount(filePath: string): number {
    if (!fs.existsSync(filePath)) {
      return 0;
    }

    const content = fs.readFileSync(filePath, 'utf-8');
    return content.trim().split('\n').filter(line => line.trim()).length;
  }

  /**
   * 验证项目路径
   */
  protected validateProjectPath(projectPath: string): void {
    if (!projectPath || typeof projectPath !== 'string') {
      throw new Error('Project path must be a non-empty string');
    }

    if (!path.isAbsolute(projectPath)) {
      throw new Error('Project path must be absolute');
    }

    if (projectPath.includes('..')) {
      throw new Error('Project path cannot contain parent directory references');
    }
  }
}


4. 具体适配器实现
4.1 Claude 适配器

// backend/src/adapters/ClaudeAdapter.ts

import { BaseAdapter } from '../sdk-core/BaseAdapter';
import {
  SDKMetadata,
  UnifiedMessage,
  UnifiedSettings,
  UnifiedUserState,
  UnifiedMCPConfig,
  UnifiedSessionInfo,
  UnifiedSessionHistory,
  SessionReadOptions,
  ContentBlock
} from '../sdk-core/types';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Claude SDK 元数据
 */
export const ClaudeMetadata: SDKMetadata = {
  id: 'claude-code',
  name: 'Claude Code',
  version: '1.0.0',
  description: 'Anthropic Claude Code SDK',
  capabilities: {
    supportsStreaming: true,
    supportsSessionHistory: true,
    supportsSubAgents: true,
    supportsMCP: true,
    supportsTools: true,
    messageFormat: 'jsonl'
  },
  configFiles: {
    settings: '.claude.json',  // 在 home 目录
    mcp: 'mcp/servers.json',
    userState: undefined
  },
  directory: {
    root: '.claude',
    projects: 'projects',
    sessions: 'jsonl'
  }
};

/**
 * Claude SDK 适配器
 */
export class ClaudeAdapter extends BaseAdapter {
  constructor() {
    super(ClaudeMetadata);
  }

  // ==================== 路径编码 ====================

  encode(projectPath: string): string {
    this.validateProjectPath(projectPath);
    
    // Claude: 替换 / 和 . 为 -
    let resolvedPath = projectPath;
    try {
      resolvedPath = fs.realpathSync(projectPath);
    } catch {
      // 使用原始路径
    }
    
    return resolvedPath.replace(/[\/\.]/g, '-');
  }

  decode(encodedPath: string): string {
    // 无法完全还原，因为 . 也被替换了
    // 返回近似值
    return encodedPath.replace(/-/g, '/');
  }

  // ==================== 消息转换 ====================

  fromSDKFormat(rawMessage: any): UnifiedMessage {
    // Claude 消息格式转换
    const content: ContentBlock[] = [];

    if (rawMessage.message?.content) {
      const rawContent = rawMessage.message.content;
      
      if (typeof rawContent === 'string') {
        content.push({ type: 'text', text: rawContent });
      } else if (Array.isArray(rawContent)) {
        for (const block of rawContent) {
          switch (block.type) {
            case 'text':
              content.push({ type: 'text', text: block.text });
              break;
            case 'thinking':
              content.push({ type: 'thinking', thinking: block.thinking, signature: block.signature });
              break;
            case 'tool_use':
              content.push({
                type: 'tool_use',
                id: block.id,
                name: block.name,
                input: block.input
              });
              break;
            case 'tool_result':
              content.push({
                type: 'tool_result',
                toolUseId: block.tool_use_id,
                content: typeof block.content === 'string' ? block.content : JSON.stringify(block.content),
                isError: block.is_error || false
              });
              break;
          }
        }
      }
    }

    return {
      id: rawMessage.uuid || rawMessage.id,
      type: rawMessage.type === 'user' ? 'user' : 
            rawMessage.type === 'assistant' ? 'assistant' :
            rawMessage.type === 'summary' ? 'summary' : 'system',
      role: rawMessage.message?.role,
      content,
      timestamp: new Date(rawMessage.timestamp).getTime(),
      sessionId: rawMessage.sessionId,
      parentId: rawMessage.parentUuid,
      raw: rawMessage
    };
  }

  toSDKFormat(message: UnifiedMessage): any {
    // 转换回 Claude 格式（如果需要写入）
    return {
      ...message.raw,
      // 覆盖转换后的字段
    };
  }

  detectFormat(rawMessage: any): boolean {
    // Claude 特有字段检测
    return rawMessage.uuid !== undefined && 
           rawMessage.parentUuid !== undefined;
  }

  // ==================== 配置读取 ====================

  async readSettings(): Promise<UnifiedSettings> {
    // Claude 配置在 home 目录
    const configPath = path.join(process.env.HOME || '', '.claude.json');
    const raw = this.readJSON(configPath, {});

    return {
      model: raw.model,
      env: raw.env || {},
      enabledPlugins: raw.enabledPlugins || [],
      trustedDirectories: raw.trustedDirectories || [],
      raw
    };
  }

  async readUserState(): Promise<UnifiedUserState> {
    // Claude 可能没有独立的 user state 文件
    return {
      numStartups: 0,
      tipShowHistory: {},
      raw: {}
    };
  }

  async readMCPConfig(): Promise<UnifiedMCPConfig> {
    const mcpPath = path.join(this.rootDir, 'mcp', 'servers.json');
    const raw = this.readJSON(mcpPath, { mcpServers: {} });

    const servers = Object.entries(raw.mcpServers || {}).map(([name, config]: [string, any]) => ({
      name,
      type: config.type || 'stdio',
      url: config.url,
      command: config.command,
      args: config.args,
      env: config.env,
      headers: config.headers,
      status: config.disabled ? 'inactive' as const : 'active' as const
    }));

    return { servers };
  }

  async writeSettings(settings: UnifiedSettings): Promise<void> {
    const configPath = path.join(process.env.HOME || '', '.claude.json');
    fs.writeFileSync(configPath, JSON.stringify(settings.raw || settings, null, 2));
  }

  // ==================== 会话读取 ====================

  async listSessions(projectPath: string): Promise<UnifiedSessionInfo[]> {
    const projectDir = this.getProjectDataDir(projectPath);
    
    if (!fs.existsSync(projectDir)) {
      return [];
    }

    const files = fs.readdirSync(projectDir)
      .filter(f => f.endsWith('.jsonl') && !f.startsWith('agent-'));

    const sessions: UnifiedSessionInfo[] = [];

    for (const file of files) {
      const sessionId = file.replace('.jsonl', '');
      const filePath = path.join(projectDir, file);
      const stats = fs.statSync(filePath);
      const messages = this.readJSONL(filePath);

      // 提取标题
      let title = 'Untitled Session';
      const summaryMsg = messages.find((m: any) => m.type === 'summary');
      if (summaryMsg?.summary) {
        title = summaryMsg.summary;
      } else {
        const firstUserMsg = messages.find((m: any) => 
          m.type === 'user' && m.message?.content
        );
        if (firstUserMsg) {
          const content = firstUserMsg.message.content;
          title = typeof content === 'string' 
            ? content.slice(0, 50)
            : content[0]?.text?.slice(0, 50) || 'Untitled';
        }
      }

      sessions.push({
        id: sessionId,
        title,
        createdAt: stats.birthtime.toISOString(),
        lastUpdated: stats.mtime.toISOString(),
        messageCount: messages.length,
        projectPath
      });
    }

    return sessions.sort((a, b) => 
      new Date(b.lastUpdated).getTime() - new Date(a.lastUpdated).getTime()
    );
  }

  async readSessionHistory(
    projectPath: string,
    sessionId: string,
    options: SessionReadOptions = {}
  ): Promise<UnifiedSessionHistory> {
    const { limit = 100, offset = 0, reverse = true } = options;
    const sessionFile = this.getSessionFilePath(projectPath, sessionId);

    if (!fs.existsSync(sessionFile)) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    const rawMessages = this.readJSONL(sessionFile);
    const total = rawMessages.length;

    // 转换消息格式
    const messages = rawMessages.map(m => this.fromSDKFormat(m));

    // 分页
    const paginated = messages.slice(offset, offset + limit);
    
    if (reverse) {
      paginated.reverse();
    }

    return {
      sessionId,
      messages: paginated,
      total,
      hasMore: offset + limit < total
    };
  }
}

4.2 CodeBuddy 适配器

// backend/src/adapters/CodeBuddyAdapter.ts

import { BaseAdapter } from '../sdk-core/BaseAdapter';
import {
  SDKMetadata,
  UnifiedMessage,
  UnifiedSettings,
  UnifiedUserState,
  UnifiedMCPConfig,
  UnifiedSessionInfo,
  UnifiedSessionHistory,
  SessionReadOptions,
  ContentBlock
} from '../sdk-core/types';
import * as fs from 'fs';
import * as path from 'path';

/**
 * CodeBuddy SDK 元数据
 */
export const CodeBuddyMetadata: SDKMetadata = {
  id: 'codebuddy',
  name: 'CodeBuddy',
  version: '2.41.7',
  description: 'Tencent CodeBuddy Agent SDK',
  capabilities: {
    supportsStreaming: true,
    supportsSessionHistory: true,
    supportsSubAgents: true,
    supportsMCP: true,
    supportsTools: true,
    messageFormat: 'jsonl'
  },
  configFiles: {
    settings: 'settings.json',
    mcp: 'mcp.json',
    userState: 'user-state.json'
  },
  directory: {
    root: '.codebuddy',
    projects: 'projects',
    sessions: 'jsonl'
  }
};

/**
 * CodeBuddy SDK 适配器
 */
export class CodeBuddyAdapter extends BaseAdapter {
  constructor() {
    super(CodeBuddyMetadata);
  }

  // ==================== 路径编码 ====================

  encode(projectPath: string): string {
    this.validateProjectPath(projectPath);
    
    // CodeBuddy: 仅替换 / 为 -, 移除开头的 -
    let resolvedPath = projectPath;
    try {
      resolvedPath = fs.realpathSync(projectPath);
    } catch {
      // 使用原始路径
    }
    
    return resolvedPath.replace(/\//g, '-').replace(/^-/, '');
  }

  decode(encodedPath: string): string {
    return '/' + encodedPath.replace(/-/g, '/');
  }

  // ==================== 消息转换 ====================

  fromSDKFormat(rawMessage: any): UnifiedMessage {
    // CodeBuddy 消息格式转换
    const content: ContentBlock[] = [];

    // CodeBuddy 使用 content 数组
    if (Array.isArray(rawMessage.content)) {
      for (const block of rawMessage.content) {
        switch (block.type) {
          case 'input_text':
          case 'output_text':
            content.push({ type: 'text', text: block.text });
            break;
          case 'reasoning_text':
            content.push({ type: 'thinking', thinking: block.text });
            break;
        }
      }
    }

    // 确定消息类型
    let type: UnifiedMessage['type'] = 'system';
    if (rawMessage.type === 'message') {
      type = rawMessage.role === 'user' ? 'user' : 'assistant';
    } else if (rawMessage.type === 'reasoning') {
      type = 'thinking';
    } else if (rawMessage.type === 'function_call') {
      type = 'tool_use';
    } else if (rawMessage.type === 'function_result') {
      type = 'tool_result';
    }

    const unified: UnifiedMessage = {
      id: rawMessage.id,
      type,
      role: rawMessage.role,
      content,
      timestamp: rawMessage.timestamp,
      sessionId: rawMessage.sessionId,
      parentId: rawMessage.parentId,
      raw: rawMessage
    };

    // 工具调用相关
    if (rawMessage.type === 'function_call') {
      unified.toolCall = {
        id: rawMessage.callId || rawMessage.id,
        name: rawMessage.name,
        input: rawMessage.arguments ? JSON.parse(rawMessage.arguments) : {}
      };
    }

    // 工具结果相关
    if (rawMessage.type === 'function_result') {
      unified.toolResult = {
        toolCallId: rawMessage.callId,
        content: JSON.stringify(rawMessage.result),
        isError: false
      };
    }

    return unified;
  }

  toSDKFormat(message: UnifiedMessage): any {
    // 转换回 CodeBuddy 格式
    return message.raw;
  }

  detectFormat(rawMessage: any): boolean {
    // CodeBuddy 特有字段检测
    return rawMessage.type !== undefined &&
           ['message', 'reasoning', 'function_call', 'function_result', 'file-history-snapshot']
             .includes(rawMessage.type);
  }

  // ==================== 配置读取 ====================

  async readSettings(): Promise<UnifiedSettings> {
    const settingsPath = path.join(this.rootDir, 'settings.json');
    const raw = this.readJSON(settingsPath, {});

    return {
      model: raw.model,
      env: raw.env || {},
      enabledPlugins: raw.enabledPlugins || [],
      trustedDirectories: raw.trustedDirectories || [],
      raw
    };
  }

  async readUserState(): Promise<UnifiedUserState> {
    const statePath = path.join(this.rootDir, 'user-state.json');
    const raw = this.readJSON(statePath, {});

    const tipShowHistory: Record<string, { count: number; lastShown: number }> = {};
    
    for (const [key, value] of Object.entries(raw.tipShowHistory || {})) {
      if (typeof value === 'object' && value !== null) {
        tipShowHistory[key] = {
          count: (value as any).count || 0,
          lastShown: (value as any).lastShown || 0
        };
      }
    }

    return {
      numStartups: raw.numStartups || 0,
      tipShowHistory,
      lastTipShown: raw.lastTipShown,
      raw
    };
  }

  async readMCPConfig(): Promise<UnifiedMCPConfig> {
    const mcpPath = path.join(this.rootDir, 'mcp.json');
    const raw = this.readJSON(mcpPath, { mcpServers: {} });

    const servers = Object.entries(raw.mcpServers || {}).map(([name, config]: [string, any]) => {
      // 确定类型
      let type: 'stdio' | 'http' | 'sse' = 'stdio';
      if (config.type === 'http' || config.type === 'sse') {
        type = config.type;
      } else if (config.transportType === 'streamable-http') {
        type = 'http';
      } else if (config.url) {
        type = 'http';
      }

      return {
        name,
        type,
        url: config.url,
        command: config.command,
        args: config.args,
        env: config.env,
        headers: config.headers,
        status: config.disabled ? 'inactive' as const : 'active' as const
      };
    });

    return { servers };
  }

  async writeSettings(settings: UnifiedSettings): Promise<void> {
    const settingsPath = path.join(this.rootDir, 'settings.json');
    fs.writeFileSync(settingsPath, JSON.stringify(settings.raw || settings, null, 2));
  }

  // ==================== 会话读取 ====================

  async listSessions(projectPath: string): Promise<UnifiedSessionInfo[]> {
    const projectDir = this.getProjectDataDir(projectPath);
    
    if (!fs.existsSync(projectDir)) {
      return [];
    }

    const files = fs.readdirSync(projectDir)
      .filter(f => f.endsWith('.jsonl') && !f.startsWith('agent-'));

    const sessions: UnifiedSessionInfo[] = [];

    for (const file of files) {
      const sessionId = file.replace('.jsonl', '');
      const filePath = path.join(projectDir, file);
      const stats = fs.statSync(filePath);
      const messages = this.readJSONL(filePath);

      // 提取标题
      let title = 'Untitled Session';
      const firstUserMsg = messages.find((m: any) => 
        m.type === 'message' && m.role === 'user' && m.content?.length > 0
      );
      
      if (firstUserMsg?.content) {
        const textBlock = firstUserMsg.content.find((c: any) => 
          c.type === 'input_text'
        );
        if (textBlock?.text) {
          title = textBlock.text.slice(0, 50);
          if (textBlock.text.length > 50) title += '...';
        }
      }

      // 从最后一条消息获取时间戳
      const lastMsg = messages[messages.length - 1];
      const lastUpdated = lastMsg?.timestamp 
        ? new Date(lastMsg.timestamp).toISOString()
        : stats.mtime.toISOString();

      sessions.push({
        id: sessionId,
        title,
        createdAt: stats.birthtime.toISOString(),
        lastUpdated,
        messageCount: messages.length,
        projectPath
      });
    }

    return sessions.sort((a, b) => 
      new Date(b.lastUpdated).getTime() - new Date(a.lastUpdated).getTime()
    );
  }

  async readSessionHistory(
    projectPath: string,
    sessionId: string,
    options: SessionReadOptions = {}
  ): Promise<UnifiedSessionHistory> {
    const { limit = 100, offset = 0, reverse = true } = options;
    const sessionFile = this.getSessionFilePath(projectPath, sessionId);

    if (!fs.existsSync(sessionFile)) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    const rawMessages = this.readJSONL(sessionFile);
    const total = rawMessages.length;

    // 转换消息格式
    const messages = rawMessages.map(m => this.fromSDKFormat(m));

    // 分页
    const paginated = messages.slice(offset, offset + limit);
    
    if (reverse) {
      paginated.reverse();
    }

    return {
      sessionId,
      messages: paginated,
      total,
      hasMore: offset + limit < total
    };
  }
}


5. 注册与初始化
5.1 SDK 注册

// backend/src/config/registerSDKs.ts

import { SDKRegistry } from '../sdk-core/SDKRegistry';
import { ClaudeAdapter, ClaudeMetadata } from '../adapters/ClaudeAdapter';
import { CodeBuddyAdapter, CodeBuddyMetadata } from '../adapters/CodeBuddyAdapter';

/**
 * 注册所有可用的 SDK 适配器
 */
export function registerSDKs(): void {
  const registry = SDKRegistry.getInstance();

  // 注册 Claude SDK
  registry.register({
    metadata: ClaudeMetadata,
    factory: () => new ClaudeAdapter()
  });

  // 注册 CodeBuddy SDK
  registry.register({
    metadata: CodeBuddyMetadata,
    factory: () => new CodeBuddyAdapter()
  });

  // 未来可以在这里注册更多 SDK
  // registry.register({
  //   metadata: CursorMetadata,
  //   factory: () => new CursorAdapter()
  // });
}

/**
 * 获取当前配置的 SDK 引擎
 */
export function getConfiguredEngine(): string {
  return process.env.AGENT_SDK || 'claude-code';
}

/**
 * 初始化并激活配置的 SDK
 */
export async function initializeSDK(): Promise<void> {
  const registry = SDKRegistry.getInstance();
  const engine = getConfiguredEngine();

  if (!registry.hasSDK(engine)) {
    console.warn(`⚠️  SDK "${engine}" is not registered, falling back to "claude-code"`);
    process.env.AGENT_SDK = 'claude-code';
  }

  await registry.activate(getConfiguredEngine());
}

5.2 在应用中使用

// backend/src/routes/sessions.ts (重构后)

import { Router } from 'express';
import { SDKRegistry } from '../sdk-core/SDKRegistry';
import { getConfiguredEngine } from '../config/registerSDKs';

const router = Router();

/**
 * 获取当前 SDK 适配器
 */
function getAdapter() {
  return SDKRegistry.getInstance().getActiveAdapter();
}

/**
 * GET /api/sessions - 列出项目会话
 */
router.get('/', async (req, res) => {
  const { projectPath } = req.query;
  
  if (!projectPath || typeof projectPath !== 'string') {
    return res.status(400).json({ error: 'Project path is required' });
  }

  try {
    const adapter = getAdapter();
    const sessions = await adapter.listSessions(projectPath);
    
    res.json({
      engine: adapter.metadata.id,
      sessions
    });
  } catch (error) {
    console.error('Failed to list sessions:', error);
    res.status(500).json({ error: 'Failed to list sessions' });
  }
});

/**
 * GET /api/sessions/:id - 获取会话历史
 */
router.get('/:sessionId', async (req, res) => {
  const { sessionId } = req.params;
  const { projectPath, limit, offset } = req.query;

  if (!projectPath || typeof projectPath !== 'string') {
    return res.status(400).json({ error: 'Project path is required' });
  }

  try {
    const adapter = getAdapter();
    const history = await adapter.readSessionHistory(
      projectPath,
      sessionId,
      {
        limit: limit ? parseInt(limit as string) : undefined,
        offset: offset ? parseInt(offset as string) : undefined
      }
    );

    res.json({
      engine: adapter.metadata.id,
      ...history
    });
  } catch (error) {
    console.error('Failed to read session history:', error);
    res.status(500).json({ error: 'Failed to read session history' });
  }
});

export default router;


6. 新增 SDK 接入指南
6.1 接入步骤

┌─────────────────────────────────────────────────────────────────┐
│                    新增 SDK 接入步骤                             │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Step 1: 定义 SDK 元数据                                         │
│  ├─ 创建 src/adapters/NewSDKAdapter.ts                          │
│  └─ 定义 metadata 对象                                           │
│                                                                  │
│  Step 2: 实现适配器类                                            │
│  ├─ 继承 BaseAdapter                                            │
│  ├─ 实现路径编码 (encode/decode)                                 │
│  ├─ 实现消息转换 (fromSDKFormat/toSDKFormat)                     │
│  ├─ 实现配置读取 (readSettings/readUserState/readMCPConfig)     │
│  └─ 实现会话读取 (listSessions/readSessionHistory)              │
│                                                                  │
│  Step 3: 注册适配器                                              │
│  └─ 在 registerSDKs.ts 中添加注册                                │
│                                                                  │
│  Step 4: 测试验证                                                │
│  ├─ 路径编码测试                                                 │
│  ├─ 消息格式转换测试                                             │
│  └─ 端到端集成测试                                               │
│                                                                  │
│  Step 5: 文档更新                                                │
│  └─ 更新 README 和 CHANGELOG                                     │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘

6.2 最小实现示例

// backend/src/adapters/MinimalAdapter.ts

import { BaseAdapter } from '../sdk-core/BaseAdapter';
import { SDKMetadata, UnifiedMessage, UnifiedSettings, UnifiedSessionInfo } from '../sdk-core/types';

export const MinimalMetadata: SDKMetadata = {
  id: 'minimal-sdk',
  name: 'Minimal SDK',
  version: '1.0.0',
  description: 'A minimal SDK adapter example',
  capabilities: {
    supportsStreaming: true,
    supportsSessionHistory: true,
    supportsSubAgents: false,
    supportsMCP: false,
    supportsTools: true,
    messageFormat: 'jsonl'
  },
  configFiles: {
    settings: 'settings.json'
  },
  directory: {
    root: '.minimal',
    projects: 'projects',
    sessions: 'jsonl'
  }
};

export class MinimalAdapter extends BaseAdapter {
  constructor() {
    super(MinimalMetadata);
  }

  // 路径编码
  encode(projectPath: string): string {
    return projectPath.replace(/\//g, '_');
  }

  decode(encodedPath: string): string {
    return encodedPath.replace(/_/g, '/');
  }

  // 消息转换
  fromSDKFormat(rawMessage: any): UnifiedMessage {
    return {
      id: rawMessage.id,
      type: rawMessage.role || 'system',
      content: [{ type: 'text', text: rawMessage.content }],
      timestamp: Date.now(),
      sessionId: rawMessage.sessionId,
      raw: rawMessage
    };
  }

  toSDKFormat(message: UnifiedMessage): any {
    return message.raw;
  }

  detectFormat(rawMessage: any): boolean {
    return rawMessage.id && rawMessage.content;
  }

  // 配置读取
  async readSettings(): Promise<UnifiedSettings> {
    return { env: {}, enabledPlugins: [], trustedDirectories: [] };
  }

  async readUserState(): Promise<any> {
    return { numStartups: 0, tipShowHistory: {} };
  }

  async readMCPConfig(): Promise<any> {
    return { servers: [] };
  }

  async writeSettings(settings: UnifiedSettings): Promise<void> {
    // 实现写入逻辑
  }

  // 会话读取
  async listSessions(projectPath: string): Promise<UnifiedSessionInfo[]> {
    return [];
  }

  async readSessionHistory(projectPath: string, sessionId: string, options?: any): Promise<any> {
    return { sessionId, messages: [], total: 0, hasMore: false };
  }
}


7. 实施计划
Phase 1: 核心抽象层 (3-4 天)
●[ ] 创建 sdk-core/ 目录结构
●[ ] 实现 types.ts 类型定义
●[ ] 实现 BaseAdapter.ts 基类
●[ ] 实现 SDKRegistry.ts 注册中心
●[ ] 编写单元测试
Phase 2: Claude 适配器迁移 (2-3 天)
●[ ] 提取现有代码到 ClaudeAdapter.ts
●[ ] 实现所有抽象方法
●[ ] 验证功能等价性
●[ ] 编写迁移测试
Phase 3: CodeBuddy 适配器 (2-3 天)
●[ ] 实现 CodeBuddyAdapter.ts
●[ ] 路径编码实现
●[ ] 消息格式转换
●[ ] 配置读取适配
Phase 4: 路由层重构 (2 天)
●[ ] 重构 routes/sessions.ts
●[ ] 重构 sessionManager.ts
●[ ] 使用 SDKRegistry 获取适配器
●[ ] 验证所有路由正常工作
Phase 5: 注册与初始化 (1 天)
●[ ] 实现 registerSDKs.ts
●[ ] 在应用启动时注册 SDK
●[ ] 环境变量切换支持
Phase 6: 测试与文档 (2 天)
●[ ] 编写适配器单元测试
●[ ] 编写集成测试
●[ ] 更新技术文档
●[ ] 编写 SDK 接入指南
总计: 12-15 天

8. 风险评估
风险	概率	影响	缓解措施
现有代码耦合度高	高	高	逐步迁移，保持向后兼容
Claude 适配器功能不完整	中	高	全面测试，对照现有功能
性能下降	低	中	缓存机制，性能测试
新 SDK 格式差异大	中	中	灵活的 MessageTransformer
团队学习成本	中	低	完善文档，示例代码

文档版本: v2.0 (Universal Architecture)
最后更新: 2026-01-29
关联版本: AgentStudio v0.3.2+
架构状态: Design Ready for Implementation

