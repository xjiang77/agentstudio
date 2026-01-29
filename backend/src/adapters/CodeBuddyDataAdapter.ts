/**
 * CodeBuddy Data Adapter
 *
 * Implements IDataAdapter for CodeBuddy's data storage format with production-ready features:
 * - Comprehensive error handling with fallbacks
 * - JSONL pagination for large session files
 * - Path validation preventing traversal attacks
 * - Zod validation for configuration files
 * - LRU caching for performance
 * - Structured logging
 */

import fs from 'fs-extra';
import path from 'path';
import { createReadStream, createWriteStream } from 'fs';
import { createInterface } from 'readline';
import { isAbsolute, normalize } from 'path';
import { z } from 'zod';
import type { Message } from '@anthropic-ai/sdk';
import LRUCache from 'lru-cache';
import type {
  IDataAdapter,
  AdapterType,
  Settings,
  ProjectMetadata,
  SessionMetadata,
  SessionHistoryResult,
  SessionHistoryOptions,
} from './types.js';
import {
  SessionNotFoundError,
  ProjectNotFoundError,
  InvalidPathError,
  ValidationError,
  FileOperationError,
} from './types.js';

// ==================== Zod Schemas ====================

const SettingsSchema = z.object({
  apiKey: z.string().optional(),
  model: z.string().optional(),
  theme: z.enum(['light', 'dark', 'system']).optional(),
  language: z.string().optional(),
}).passthrough();

const ProjectMetadataSchema = z.object({
  projectPath: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  createdAt: z.string().optional(),
  lastAccessedAt: z.string().optional(),
}).passthrough();

const SessionMetadataSchema = z.object({
  id: z.string(),
  title: z.string().optional(),
  createdAt: z.string(),
  lastAccessedAt: z.string().optional(),
  agentType: z.string().optional(),
}).passthrough();

const MessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.union([
    z.string(),
    z.array(z.any()),
  ]),
}).passthrough();

// ==================== Logger Placeholder ====================
// TODO: Replace with actual Pino logger instance
const logger = {
  info: (message: string, meta?: Record<string, unknown>) => console.log(`[INFO] ${message}`, meta),
  warn: (message: string, meta?: Record<string, unknown>) => console.warn(`[WARN] ${message}`, meta),
  error: (message: string, meta?: Record<string, unknown>) => console.error(`[ERROR] ${message}`, meta),
  debug: (message: string, meta?: Record<string, unknown>) => console.debug(`[DEBUG] ${message}`, meta),
};

// ==================== Metrics Placeholder ====================
// TODO: Replace with actual Prometheus metrics
const metrics = {
  increment: (metric: string, tags?: Record<string, string>) => {
    // logger.debug(`Metric: ${metric}`, tags);
  },
  histogram: (metric: string, value: number, tags?: Record<string, string>) => {
    // logger.debug(`Histogram: ${metric} = ${value}`, tags);
  },
  startTimer: () => {
    const start = Date.now();
    return {
      end: (tags?: Record<string, string>) => {
        const duration = Date.now() - start;
        // logger.debug(`Timer: ${duration}ms`, tags);
      },
    };
  },
};

// ==================== CodeBuddy Data Adapter ====================

export class CodeBuddyDataAdapter implements IDataAdapter {
  readonly type: AdapterType = 'code-buddy';
  readonly rootDir: string;

  // Caches
  private settingsCache: Settings | null = null;
  private settingsCacheTime = 0;
  private readonly SETTINGS_CACHE_TTL = 5000; // 5 seconds

  private pathEncodingCache: LRUCache<string, string>;
  private lineCountCache: LRUCache<string, number>;

  // State
  private initialized = false;

  constructor(rootDir?: string) {
    this.rootDir = rootDir || path.join(process.env.HOME || '~', '.codebuddy');

    // Initialize LRU caches
    this.pathEncodingCache = new LRUCache<string, string>({
      max: 500,
      ttl: 1000 * 60 * 5, // 5 minutes
    });

    this.lineCountCache = new LRUCache<string, number>({
      max: 100,
      ttl: 1000 * 30, // 30 seconds
    });
  }

  // ==================== Lifecycle Methods ====================

  async initialize(): Promise<void> {
    if (this.initialized) return;

    const timer = metrics.startTimer();
    try {
      logger.info('Initializing CodeBuddy adapter', { rootDir: this.rootDir });

      // Ensure root directory exists
      await fs.ensureDir(this.rootDir);

      // Ensure projects directory exists
      const projectsDir = path.join(this.rootDir, 'projects');
      await fs.ensureDir(projectsDir);

      // Validate settings file
      const settingsPath = path.join(this.rootDir, 'settings.json');
      if (!(await fs.pathExists(settingsPath))) {
        logger.warn('settings.json not found, creating default');
        await fs.writeJson(settingsPath, this.getDefaultSettings(), { spaces: 2 });
      }

      this.initialized = true;
      metrics.increment('adapter.initialize.success', { adapter: this.type });
      timer.end({ status: 'success' });

      logger.info('CodeBuddy adapter initialized successfully');
    } catch (error) {
      metrics.increment('adapter.initialize.error', { adapter: this.type });
      timer.end({ status: 'error' });
      logger.error('Failed to initialize CodeBuddy adapter', { error });
      throw error;
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      // Check root directory exists and is accessible
      await fs.access(this.rootDir);

      // Check settings file exists and is readable
      const settingsPath = path.join(this.rootDir, 'settings.json');
      await fs.access(settingsPath);

      // Try to read settings
      await this.getSettings();

      return true;
    } catch (error) {
      logger.error('Health check failed', { error, adapter: this.type });
      return false;
    }
  }

  async dispose(): Promise<void> {
    logger.info('Disposing CodeBuddy adapter');

    // Clear caches
    this.pathEncodingCache.clear();
    this.lineCountCache.clear();
    this.settingsCache = null;

    this.initialized = false;
  }

  // ==================== Config Operations ====================

  async getSettings(): Promise<Settings> {
    const timer = metrics.startTimer();
    try {
      // Check cache first
      if (this.settingsCache && Date.now() - this.settingsCacheTime < this.SETTINGS_CACHE_TTL) {
        timer.end({ status: 'success', cached: 'true' });
        return this.settingsCache;
      }

      const settingsPath = path.join(this.rootDir, 'settings.json');

      // Check if file exists
      if (!(await fs.pathExists(settingsPath))) {
        logger.warn('settings.json not found, returning defaults');
        return this.getDefaultSettings();
      }

      const data = await fs.readJson(settingsPath);

      // Zod validation
      const validationResult = SettingsSchema.safeParse(data);
      if (!validationResult.success) {
        logger.error('Settings validation failed', {
          errors: validationResult.error.errors,
          path: settingsPath,
        });

        // Backup corrupted file
        await this.backupCorruptedFile(settingsPath);

        metrics.increment('adapter.settings.validation_error', { adapter: this.type });
        return this.getDefaultSettings();
      }

      this.settingsCache = validationResult.data;
      this.settingsCacheTime = Date.now();

      timer.end({ status: 'success', cached: 'false' });
      return validationResult.data;

    } catch (error) {
      logger.error('Failed to read settings', { error, adapter: this.type });
      metrics.increment('adapter.settings.read.error', { adapter: this.type });
      timer.end({ status: 'error' });

      // Return defaults as fallback
      return this.getDefaultSettings();
    }
  }

  async updateSettings(settings: Partial<Settings>): Promise<void> {
    const timer = metrics.startTimer();
    try {
      const settingsPath = path.join(this.rootDir, 'settings.json');

      // Read current settings
      const current = await this.getSettings();
      const updated = { ...current, ...settings };

      // Validate before writing
      const validationResult = SettingsSchema.safeParse(updated);
      if (!validationResult.success) {
        throw new ValidationError(
          'Invalid settings data',
          this.type,
          validationResult.error.errors
        );
      }

      // Write atomically
      const tempPath = `${settingsPath}.tmp`;
      await fs.writeJson(tempPath, validationResult.data, { spaces: 2 });
      await fs.move(tempPath, settingsPath, { overwrite: true });

      // Invalidate cache
      this.settingsCache = null;

      metrics.increment('adapter.settings.update.success', { adapter: this.type });
      timer.end({ status: 'success' });
      logger.info('Settings updated successfully');

    } catch (error) {
      logger.error('Failed to update settings', { error, adapter: this.type });
      metrics.increment('adapter.settings.update.error', { adapter: this.type });
      timer.end({ status: 'error' });
      throw error;
    }
  }

  async getMcpConfig(): Promise<Record<string, unknown>> {
    const timer = metrics.startTimer();
    try {
      const mcpPath = path.join(this.rootDir, 'mcp.json');

      if (!(await fs.pathExists(mcpPath))) {
        logger.info('mcp.json not found, returning empty config');
        return {};
      }

      const data = await fs.readJson(mcpPath);
      timer.end({ status: 'success' });
      return data;

    } catch (error) {
      logger.error('Failed to read MCP config', { error, adapter: this.type });
      metrics.increment('adapter.mcp.read.error', { adapter: this.type });
      timer.end({ status: 'error' });
      return {}; // Return empty config as fallback
    }
  }

  async updateMcpConfig(config: Record<string, unknown>): Promise<void> {
    const timer = metrics.startTimer();
    try {
      const mcpPath = path.join(this.rootDir, 'mcp.json');

      // Write atomically
      const tempPath = `${mcpPath}.tmp`;
      await fs.writeJson(tempPath, config, { spaces: 2 });
      await fs.move(tempPath, mcpPath, { overwrite: true });

      metrics.increment('adapter.mcp.update.success', { adapter: this.type });
      timer.end({ status: 'success' });
      logger.info('MCP config updated successfully');

    } catch (error) {
      logger.error('Failed to update MCP config', { error, adapter: this.type });
      metrics.increment('adapter.mcp.update.error', { adapter: this.type });
      timer.end({ status: 'error' });
      throw error;
    }
  }

  // ==================== Session Operations ====================

  async listSessions(projectPath: string): Promise<SessionMetadata[]> {
    const timer = metrics.startTimer();
    try {
      this.validateProjectPath(projectPath);

      const encodedPath = this.encodeProjectPath(projectPath);
      const projectDir = path.join(this.rootDir, 'projects', encodedPath);

      if (!(await fs.pathExists(projectDir))) {
        logger.debug('Project directory not found', { projectPath, projectDir });
        return [];
      }

      const files = await fs.readdir(projectDir);
      const sessions: SessionMetadata[] = [];

      for (const file of files) {
        if (!file.endsWith('.jsonl')) continue;

        const sessionId = file.replace('.jsonl', '');
        const sessionPath = path.join(projectDir, file);

        try {
          // Read first line for metadata
          const firstLine = await this.readFirstLine(sessionPath);
          if (firstLine) {
            const message = JSON.parse(firstLine);
            sessions.push({
              id: sessionId,
              createdAt: message.timestamp || new Date().toISOString(),
              title: this.extractTitle(message),
            });
          }
        } catch (error) {
          logger.warn('Failed to read session file', { file, error });
          // Skip corrupted session files
          continue;
        }
      }

      timer.end({ status: 'success', count: sessions.length });
      return sessions;

    } catch (error) {
      logger.error('Failed to list sessions', { error, projectPath, adapter: this.type });
      metrics.increment('adapter.sessions.list.error', { adapter: this.type });
      timer.end({ status: 'error' });
      return []; // Return empty array as fallback
    }
  }

  async getSessionHistory(
    projectPath: string,
    sessionId: string,
    options: SessionHistoryOptions = {}
  ): Promise<SessionHistoryResult> {
    const { limit = 100, offset = 0, reverse = true } = options;
    const timer = metrics.startTimer();

    try {
      this.validateProjectPath(projectPath);

      const encodedPath = this.encodeProjectPath(projectPath);
      const sessionFile = path.join(this.rootDir, 'projects', encodedPath, `${sessionId}.jsonl`);

      if (!(await fs.pathExists(sessionFile))) {
        throw new SessionNotFoundError(projectPath, sessionId, this.type);
      }

      // Get total line count (cached)
      const totalCount = await this.getLineCount(sessionFile);

      // Calculate actual offset and limit
      const actualOffset = Math.max(0, offset);
      const actualLimit = Math.min(Math.max(1, limit), 1000); // Cap at 1000 messages per request

      // Read messages with pagination
      const messages = await this.readJsonlWithPagination(
        sessionFile,
        actualOffset,
        actualLimit,
        reverse
      );

      const hasMore = actualOffset + messages.length < totalCount;
      const nextOffset = hasMore ? actualOffset + messages.length : undefined;

      timer.end({
        status: 'success',
        messageCount: messages.length,
        totalCount,
        hasMore: hasMore.toString(),
      });

      return {
        messages,
        totalCount,
        hasMore,
        nextOffset,
      };

    } catch (error) {
      if (error instanceof SessionNotFoundError) throw error;

      logger.error('Failed to get session history', {
        error,
        projectPath,
        sessionId,
        adapter: this.type,
      });
      metrics.increment('adapter.sessions.history.error', { adapter: this.type });
      timer.end({ status: 'error' });

      throw new FileOperationError(
        'Failed to read session history',
        this.type,
        `${projectPath}/${sessionId}`,
        error
      );
    }
  }

  async appendToSession(
    projectPath: string,
    sessionId: string,
    message: Message
  ): Promise<void> {
    const timer = metrics.startTimer();
    try {
      this.validateProjectPath(projectPath);

      const encodedPath = this.encodeProjectPath(projectPath);
      const projectDir = path.join(this.rootDir, 'projects', encodedPath);
      await fs.ensureDir(projectDir);

      const sessionFile = path.join(projectDir, `${sessionId}.jsonl`);

      // Validate message
      const validationResult = MessageSchema.safeParse(message);
      if (!validationResult.success) {
        throw new ValidationError(
          'Invalid message format',
          this.type,
          validationResult.error.errors
        );
      }

      // Append to JSONL file
      const line = JSON.stringify(validationResult.data) + '\n';
      await fs.appendFile(sessionFile, line, 'utf-8');

      // Invalidate line count cache
      this.lineCountCache.delete(sessionFile);

      metrics.increment('adapter.sessions.append.success', { adapter: this.type });
      timer.end({ status: 'success' });

    } catch (error) {
      logger.error('Failed to append to session', {
        error,
        projectPath,
        sessionId,
        adapter: this.type,
      });
      metrics.increment('adapter.sessions.append.error', { adapter: this.type });
      timer.end({ status: 'error' });
      throw error;
    }
  }

  async getSessionMetadata(projectPath: string, sessionId: string): Promise<SessionMetadata | null> {
    try {
      this.validateProjectPath(projectPath);

      const encodedPath = this.encodeProjectPath(projectPath);
      const sessionFile = path.join(this.rootDir, 'projects', encodedPath, `${sessionId}.jsonl`);

      if (!(await fs.pathExists(sessionFile))) {
        return null;
      }

      // Read first line for metadata
      const firstLine = await this.readFirstLine(sessionFile);
      if (!firstLine) return null;

      const message = JSON.parse(firstLine);
      return {
        id: sessionId,
        createdAt: message.timestamp || new Date().toISOString(),
        title: this.extractTitle(message),
      };

    } catch (error) {
      logger.error('Failed to get session metadata', { error, projectPath, sessionId });
      return null;
    }
  }

  async updateSessionMetadata(
    projectPath: string,
    sessionId: string,
    metadata: Partial<SessionMetadata>
  ): Promise<void> {
    // CodeBuddy stores metadata in the first message, not separately
    // This operation is a no-op for CodeBuddy adapter
    logger.debug('updateSessionMetadata called but CodeBuddy stores metadata in messages');
  }

  async deleteSession(projectPath: string, sessionId: string): Promise<void> {
    const timer = metrics.startTimer();
    try {
      this.validateProjectPath(projectPath);

      const encodedPath = this.encodeProjectPath(projectPath);
      const sessionFile = path.join(this.rootDir, 'projects', encodedPath, `${sessionId}.jsonl`);

      if (await fs.pathExists(sessionFile)) {
        await fs.remove(sessionFile);

        // Invalidate caches
        this.lineCountCache.delete(sessionFile);

        metrics.increment('adapter.sessions.delete.success', { adapter: this.type });
        timer.end({ status: 'success' });
        logger.info('Session deleted', { projectPath, sessionId });
      }

    } catch (error) {
      logger.error('Failed to delete session', { error, projectPath, sessionId });
      metrics.increment('adapter.sessions.delete.error', { adapter: this.type });
      timer.end({ status: 'error' });
      throw error;
    }
  }

  // ==================== Project Operations ====================

  async listProjects(): Promise<ProjectMetadata[]> {
    const timer = metrics.startTimer();
    try {
      const projectsDir = path.join(this.rootDir, 'projects');

      if (!(await fs.pathExists(projectsDir))) {
        return [];
      }

      const entries = await fs.readdir(projectsDir, { withFileTypes: true });
      const projects: ProjectMetadata[] = [];

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        try {
          const projectPath = this.decodeProjectPath(entry.name);
          projects.push({
            projectPath,
            name: path.basename(projectPath),
          });
        } catch (error) {
          logger.warn('Failed to decode project path', { encoded: entry.name, error });
          continue;
        }
      }

      timer.end({ status: 'success', count: projects.length });
      return projects;

    } catch (error) {
      logger.error('Failed to list projects', { error, adapter: this.type });
      metrics.increment('adapter.projects.list.error', { adapter: this.type });
      timer.end({ status: 'error' });
      return [];
    }
  }

  async getProjectMetadata(projectPath: string): Promise<ProjectMetadata | null> {
    try {
      this.validateProjectPath(projectPath);

      const encodedPath = this.encodeProjectPath(projectPath);
      const projectDir = path.join(this.rootDir, 'projects', encodedPath);

      if (!(await fs.pathExists(projectDir))) {
        return null;
      }

      return {
        projectPath,
        name: path.basename(projectPath),
      };

    } catch (error) {
      logger.error('Failed to get project metadata', { error, projectPath });
      return null;
    }
  }

  async updateProjectMetadata(
    projectPath: string,
    metadata: Partial<ProjectMetadata>
  ): Promise<void> {
    // CodeBuddy doesn't have separate project metadata files
    // This is a no-op for CodeBuddy adapter
    logger.debug('updateProjectMetadata called but CodeBuddy has no separate metadata');
  }

  async deleteProject(projectPath: string): Promise<void> {
    const timer = metrics.startTimer();
    try {
      this.validateProjectPath(projectPath);

      const encodedPath = this.encodeProjectPath(projectPath);
      const projectDir = path.join(this.rootDir, 'projects', encodedPath);

      if (await fs.pathExists(projectDir)) {
        await fs.remove(projectDir);

        // Clear relevant caches
        this.pathEncodingCache.delete(projectPath);

        metrics.increment('adapter.projects.delete.success', { adapter: this.type });
        timer.end({ status: 'success' });
        logger.info('Project deleted', { projectPath });
      }

    } catch (error) {
      logger.error('Failed to delete project', { error, projectPath });
      metrics.increment('adapter.projects.delete.error', { adapter: this.type });
      timer.end({ status: 'error' });
      throw error;
    }
  }

  // ==================== Helper Methods ====================

  private validateProjectPath(projectPath: string): void {
    if (!projectPath) {
      throw new InvalidPathError(projectPath, 'Path is empty', this.type);
    }

    if (!isAbsolute(projectPath)) {
      throw new InvalidPathError(projectPath, 'Path must be absolute', this.type);
    }

    const normalized = normalize(projectPath);
    if (normalized.includes('..') || projectPath.includes('\0')) {
      throw new InvalidPathError(
        projectPath,
        'Path contains invalid sequences',
        this.type
      );
    }
  }

  private encodeProjectPath(projectPath: string): string {
    // Check cache first
    const cached = this.pathEncodingCache.get(projectPath);
    if (cached) return cached;

    // CodeBuddy: /Users/foo/bar -> Users-foo-bar (no leading dash)
    const encoded = projectPath
      .replace(/^\//, '') // Remove leading slash
      .replace(/\//g, '-'); // Replace slashes with dashes

    this.pathEncodingCache.set(projectPath, encoded);
    return encoded;
  }

  private decodeProjectPath(encoded: string): string {
    // CodeBuddy: Users-foo-bar -> /Users/foo/bar
    return '/' + encoded.replace(/-/g, '/');
  }

  private async readFirstLine(filePath: string): Promise<string | null> {
    return new Promise((resolve, reject) => {
      const stream = createReadStream(filePath, { encoding: 'utf-8' });
      const rl = createInterface({ input: stream });

      let firstLine: string | null = null;

      rl.on('line', (line) => {
        firstLine = line;
        rl.close();
        stream.close();
      });

      rl.on('close', () => resolve(firstLine));
      rl.on('error', reject);
      stream.on('error', reject);
    });
  }

  private async getLineCount(filePath: string): Promise<number> {
    // Check cache first
    const cached = this.lineCountCache.get(filePath);
    if (cached !== undefined) return cached;

    return new Promise((resolve, reject) => {
      let count = 0;
      const stream = createReadStream(filePath, { encoding: 'utf-8' });
      const rl = createInterface({ input: stream });

      rl.on('line', () => count++);
      rl.on('close', () => {
        this.lineCountCache.set(filePath, count);
        resolve(count);
      });
      rl.on('error', reject);
      stream.on('error', reject);
    });
  }

  private async readJsonlWithPagination(
    filePath: string,
    offset: number,
    limit: number,
    reverse: boolean
  ): Promise<Message[]> {
    return new Promise((resolve, reject) => {
      const messages: Message[] = [];
      const stream = createReadStream(filePath, { encoding: 'utf-8' });
      const rl = createInterface({ input: stream });

      let lineNumber = 0;
      const startLine = reverse ? 0 : offset;
      const endLine = reverse ? offset + limit : offset + limit;

      rl.on('line', (line) => {
        try {
          // Skip lines outside our range
          if (lineNumber < startLine || lineNumber >= endLine) {
            lineNumber++;
            return;
          }

          const message = JSON.parse(line);
          const validationResult = MessageSchema.safeParse(message);

          if (validationResult.success) {
            messages.push(validationResult.data);
          } else {
            logger.warn('Invalid message format in JSONL', {
              lineNumber,
              filePath,
              errors: validationResult.error.errors,
            });
            // Continue processing other lines
          }

          lineNumber++;

          // Stop reading if we've collected enough messages
          if (messages.length >= limit) {
            rl.close();
            stream.close();
          }
        } catch (error) {
          logger.warn('Failed to parse JSONL line', { lineNumber, error });
          lineNumber++;
          // Continue processing other lines
        }
      });

      rl.on('close', () => {
        resolve(reverse ? messages.reverse() : messages);
      });

      rl.on('error', reject);
      stream.on('error', reject);
    });
  }

  private extractTitle(message: Message): string | undefined {
    if (typeof message.content === 'string') {
      return message.content.substring(0, 50);
    }
    return undefined;
  }

  private getDefaultSettings(): Settings {
    return {
      theme: 'system',
      language: 'en',
    };
  }

  private async backupCorruptedFile(filePath: string): Promise<void> {
    try {
      const backupPath = `${filePath}.corrupted.${Date.now()}`;
      await fs.copy(filePath, backupPath);
      logger.info('Backed up corrupted file', { original: filePath, backup: backupPath });
    } catch (error) {
      logger.error('Failed to backup corrupted file', { filePath, error });
    }
  }
}
