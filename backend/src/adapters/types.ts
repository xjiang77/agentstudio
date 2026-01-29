/**
 * Data adapter types and interfaces for multi-engine support (Claude Code and CodeBuddy)
 *
 * This module defines the core abstractions for handling different data storage formats
 * while providing a unified interface to the application.
 */

import type { Message } from '@anthropic-ai/sdk';

// ==================== Base Types ====================

/**
 * Supported data adapter types
 */
export type AdapterType = 'claude-code' | 'code-buddy';

/**
 * Settings shared across both Claude Code and CodeBuddy
 */
export interface Settings {
  apiKey?: string;
  model?: string;
  theme?: 'light' | 'dark' | 'system';
  language?: string;
  [key: string]: unknown;
}

/**
 * Project metadata structure
 */
export interface ProjectMetadata {
  projectPath: string;
  name?: string;
  description?: string;
  createdAt?: string;
  lastAccessedAt?: string;
  [key: string]: unknown;
}

/**
 * Session metadata structure
 */
export interface SessionMetadata {
  id: string;
  title?: string;
  createdAt: string;
  lastAccessedAt?: string;
  agentType?: string;
  [key: string]: unknown;
}

/**
 * Paginated session history result
 */
export interface SessionHistoryResult {
  messages: Message[];
  totalCount: number;
  hasMore: boolean;
  nextOffset?: number;
}

/**
 * Options for retrieving session history
 */
export interface SessionHistoryOptions {
  limit?: number;
  offset?: number;
  reverse?: boolean;
  cacheKey?: string;
}

// ==================== Adapter Interfaces ====================

/**
 * Configuration operations (settings, user state)
 */
export interface IConfigAdapter {
  /**
   * Get user settings
   */
  getSettings(): Promise<Settings>;

  /**
   * Update user settings
   */
  updateSettings(settings: Partial<Settings>): Promise<void>;

  /**
   * Get MCP server configuration
   */
  getMcpConfig(): Promise<Record<string, unknown>>;

  /**
   * Update MCP server configuration
   */
  updateMcpConfig(config: Record<string, unknown>): Promise<void>;
}

/**
 * Session operations (conversation history)
 */
export interface ISessionAdapter {
  /**
   * Get all sessions for a project
   */
  listSessions(projectPath: string): Promise<SessionMetadata[]>;

  /**
   * Get session history with pagination support
   */
  getSessionHistory(
    projectPath: string,
    sessionId: string,
    options?: SessionHistoryOptions
  ): Promise<SessionHistoryResult>;

  /**
   * Append a message to session history
   */
  appendToSession(
    projectPath: string,
    sessionId: string,
    message: Message
  ): Promise<void>;

  /**
   * Get session metadata
   */
  getSessionMetadata(projectPath: string, sessionId: string): Promise<SessionMetadata | null>;

  /**
   * Update session metadata
   */
  updateSessionMetadata(
    projectPath: string,
    sessionId: string,
    metadata: Partial<SessionMetadata>
  ): Promise<void>;

  /**
   * Delete a session
   */
  deleteSession(projectPath: string, sessionId: string): Promise<void>;
}

/**
 * Project operations (project metadata)
 */
export interface IProjectAdapter {
  /**
   * List all projects
   */
  listProjects(): Promise<ProjectMetadata[]>;

  /**
   * Get project metadata
   */
  getProjectMetadata(projectPath: string): Promise<ProjectMetadata | null>;

  /**
   * Update project metadata
   */
  updateProjectMetadata(projectPath: string, metadata: Partial<ProjectMetadata>): Promise<void>;

  /**
   * Delete project and all its sessions
   */
  deleteProject(projectPath: string): Promise<void>;
}

/**
 * Complete data adapter interface with lifecycle methods
 */
export interface IDataAdapter extends IConfigAdapter, ISessionAdapter, IProjectAdapter {
  /**
   * Adapter type identifier
   */
  readonly type: AdapterType;

  /**
   * Root directory for data storage
   */
  readonly rootDir: string;

  /**
   * Initialize the adapter (create directories, validate config, etc.)
   */
  initialize(): Promise<void>;

  /**
   * Health check - returns true if adapter is functioning correctly
   */
  healthCheck(): Promise<boolean>;

  /**
   * Cleanup resources (close file handles, clear caches, etc.)
   */
  dispose(): Promise<void>;
}

// ==================== Error Types ====================

/**
 * Base error class for adapter-related errors
 */
export class AdapterError extends Error {
  constructor(
    message: string,
    public readonly adapterType: AdapterType,
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = 'AdapterError';
  }
}

/**
 * Error thrown when a session is not found
 */
export class SessionNotFoundError extends AdapterError {
  constructor(
    public readonly projectPath: string,
    public readonly sessionId: string,
    adapterType: AdapterType
  ) {
    super(
      `Session not found: ${sessionId} in project ${projectPath}`,
      adapterType
    );
    this.name = 'SessionNotFoundError';
  }
}

/**
 * Error thrown when a project is not found
 */
export class ProjectNotFoundError extends AdapterError {
  constructor(
    public readonly projectPath: string,
    adapterType: AdapterType
  ) {
    super(`Project not found: ${projectPath}`, adapterType);
    this.name = 'ProjectNotFoundError';
  }
}

/**
 * Error thrown when path validation fails
 */
export class InvalidPathError extends AdapterError {
  constructor(
    public readonly path: string,
    public readonly reason: string,
    adapterType: AdapterType
  ) {
    super(`Invalid path: ${path} - ${reason}`, adapterType);
    this.name = 'InvalidPathError';
  }
}

/**
 * Error thrown when data validation fails
 */
export class ValidationError extends AdapterError {
  constructor(
    message: string,
    adapterType: AdapterType,
    public readonly validationErrors?: unknown[]
  ) {
    super(message, adapterType);
    this.name = 'ValidationError';
  }
}

/**
 * Error thrown when file operations fail
 */
export class FileOperationError extends AdapterError {
  constructor(
    message: string,
    adapterType: AdapterType,
    public readonly filePath: string,
    cause?: unknown
  ) {
    super(message, adapterType, cause);
    this.name = 'FileOperationError';
  }
}
