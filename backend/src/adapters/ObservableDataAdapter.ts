/**
 * Observable Data Adapter
 *
 * Decorator that wraps any IDataAdapter and adds comprehensive observability:
 * - Metrics for all operations (duration, success/failure counts)
 * - Structured logging with contextual information
 * - Error tracking with error types
 *
 * This follows the Decorator pattern to add cross-cutting concerns without modifying
 * the underlying adapter implementation.
 */

import type { Message } from '@anthropic-ai/sdk';
import type {
  IDataAdapter,
  AdapterType,
  Settings,
  ProjectMetadata,
  SessionMetadata,
  SessionHistoryResult,
  SessionHistoryOptions,
} from './types.js';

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
        metrics.histogram('adapter.operation.duration_ms', duration, tags);
      },
    };
  },
};

// ==================== Observable Data Adapter ====================

export class ObservableDataAdapter implements IDataAdapter {
  constructor(private readonly delegate: IDataAdapter) {}

  get type(): AdapterType {
    return this.delegate.type;
  }

  get rootDir(): string {
    return this.delegate.rootDir;
  }

  // ==================== Lifecycle Methods ====================

  async initialize(): Promise<void> {
    const timer = metrics.startTimer();
    const operation = 'initialize';

    try {
      logger.info('Initializing adapter', { adapter: this.type, operation });

      await this.delegate.initialize();

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });

      logger.info('Adapter initialized successfully', { adapter: this.type, operation });
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Adapter initialization failed', {
        adapter: this.type,
        operation,
        error,
      });
      throw error;
    }
  }

  async healthCheck(): Promise<boolean> {
    const timer = metrics.startTimer();
    const operation = 'healthCheck';

    try {
      const isHealthy = await this.delegate.healthCheck();

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
        healthy: isHealthy.toString(),
      });
      timer.end({ adapter: this.type, operation, status: 'success', healthy: isHealthy.toString() });

      return isHealthy;
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Health check failed', { adapter: this.type, operation, error });
      return false;
    }
  }

  async dispose(): Promise<void> {
    const timer = metrics.startTimer();
    const operation = 'dispose';

    try {
      logger.info('Disposing adapter', { adapter: this.type, operation });

      await this.delegate.dispose();

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });

      logger.info('Adapter disposed successfully', { adapter: this.type, operation });
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Adapter disposal failed', { adapter: this.type, operation, error });
      throw error;
    }
  }

  // ==================== Config Operations ====================

  async getSettings(): Promise<Settings> {
    const timer = metrics.startTimer();
    const operation = 'getSettings';

    try {
      const settings = await this.delegate.getSettings();

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });

      return settings;
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to get settings', { adapter: this.type, operation, error });
      throw error;
    }
  }

  async updateSettings(settings: Partial<Settings>): Promise<void> {
    const timer = metrics.startTimer();
    const operation = 'updateSettings';

    try {
      logger.info('Updating settings', { adapter: this.type, operation });

      await this.delegate.updateSettings(settings);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });

      logger.info('Settings updated successfully', { adapter: this.type, operation });
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to update settings', { adapter: this.type, operation, error });
      throw error;
    }
  }

  async getMcpConfig(): Promise<Record<string, unknown>> {
    const timer = metrics.startTimer();
    const operation = 'getMcpConfig';

    try {
      const config = await this.delegate.getMcpConfig();

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });

      return config;
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to get MCP config', { adapter: this.type, operation, error });
      throw error;
    }
  }

  async updateMcpConfig(config: Record<string, unknown>): Promise<void> {
    const timer = metrics.startTimer();
    const operation = 'updateMcpConfig';

    try {
      logger.info('Updating MCP config', { adapter: this.type, operation });

      await this.delegate.updateMcpConfig(config);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });

      logger.info('MCP config updated successfully', { adapter: this.type, operation });
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to update MCP config', { adapter: this.type, operation, error });
      throw error;
    }
  }

  // ==================== Session Operations ====================

  async listSessions(projectPath: string): Promise<SessionMetadata[]> {
    const timer = metrics.startTimer();
    const operation = 'listSessions';

    try {
      const sessions = await this.delegate.listSessions(projectPath);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      metrics.histogram('adapter.sessions.count', sessions.length, {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success', count: sessions.length.toString() });

      return sessions;
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to list sessions', {
        adapter: this.type,
        operation,
        projectPath,
        error,
      });
      throw error;
    }
  }

  async getSessionHistory(
    projectPath: string,
    sessionId: string,
    options?: SessionHistoryOptions
  ): Promise<SessionHistoryResult> {
    const timer = metrics.startTimer();
    const operation = 'getSessionHistory';

    try {
      const result = await this.delegate.getSessionHistory(projectPath, sessionId, options);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      metrics.histogram('adapter.sessions.messages.count', result.messages.length, {
        adapter: this.type,
        operation,
      });
      timer.end({
        adapter: this.type,
        operation,
        status: 'success',
        messageCount: result.messages.length.toString(),
        hasMore: result.hasMore.toString(),
      });

      return result;
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to get session history', {
        adapter: this.type,
        operation,
        projectPath,
        sessionId,
        error,
      });
      throw error;
    }
  }

  async appendToSession(
    projectPath: string,
    sessionId: string,
    message: Message
  ): Promise<void> {
    const timer = metrics.startTimer();
    const operation = 'appendToSession';

    try {
      await this.delegate.appendToSession(projectPath, sessionId, message);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to append to session', {
        adapter: this.type,
        operation,
        projectPath,
        sessionId,
        error,
      });
      throw error;
    }
  }

  async getSessionMetadata(
    projectPath: string,
    sessionId: string
  ): Promise<SessionMetadata | null> {
    const timer = metrics.startTimer();
    const operation = 'getSessionMetadata';

    try {
      const metadata = await this.delegate.getSessionMetadata(projectPath, sessionId);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
        found: (metadata !== null).toString(),
      });
      timer.end({
        adapter: this.type,
        operation,
        status: 'success',
        found: (metadata !== null).toString(),
      });

      return metadata;
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to get session metadata', {
        adapter: this.type,
        operation,
        projectPath,
        sessionId,
        error,
      });
      throw error;
    }
  }

  async updateSessionMetadata(
    projectPath: string,
    sessionId: string,
    metadata: Partial<SessionMetadata>
  ): Promise<void> {
    const timer = metrics.startTimer();
    const operation = 'updateSessionMetadata';

    try {
      await this.delegate.updateSessionMetadata(projectPath, sessionId, metadata);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to update session metadata', {
        adapter: this.type,
        operation,
        projectPath,
        sessionId,
        error,
      });
      throw error;
    }
  }

  async deleteSession(projectPath: string, sessionId: string): Promise<void> {
    const timer = metrics.startTimer();
    const operation = 'deleteSession';

    try {
      logger.info('Deleting session', {
        adapter: this.type,
        operation,
        projectPath,
        sessionId,
      });

      await this.delegate.deleteSession(projectPath, sessionId);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });

      logger.info('Session deleted successfully', {
        adapter: this.type,
        operation,
        projectPath,
        sessionId,
      });
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to delete session', {
        adapter: this.type,
        operation,
        projectPath,
        sessionId,
        error,
      });
      throw error;
    }
  }

  // ==================== Project Operations ====================

  async listProjects(): Promise<ProjectMetadata[]> {
    const timer = metrics.startTimer();
    const operation = 'listProjects';

    try {
      const projects = await this.delegate.listProjects();

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      metrics.histogram('adapter.projects.count', projects.length, {
        adapter: this.type,
        operation,
      });
      timer.end({
        adapter: this.type,
        operation,
        status: 'success',
        count: projects.length.toString(),
      });

      return projects;
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to list projects', { adapter: this.type, operation, error });
      throw error;
    }
  }

  async getProjectMetadata(projectPath: string): Promise<ProjectMetadata | null> {
    const timer = metrics.startTimer();
    const operation = 'getProjectMetadata';

    try {
      const metadata = await this.delegate.getProjectMetadata(projectPath);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
        found: (metadata !== null).toString(),
      });
      timer.end({
        adapter: this.type,
        operation,
        status: 'success',
        found: (metadata !== null).toString(),
      });

      return metadata;
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to get project metadata', {
        adapter: this.type,
        operation,
        projectPath,
        error,
      });
      throw error;
    }
  }

  async updateProjectMetadata(
    projectPath: string,
    metadata: Partial<ProjectMetadata>
  ): Promise<void> {
    const timer = metrics.startTimer();
    const operation = 'updateProjectMetadata';

    try {
      await this.delegate.updateProjectMetadata(projectPath, metadata);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to update project metadata', {
        adapter: this.type,
        operation,
        projectPath,
        error,
      });
      throw error;
    }
  }

  async deleteProject(projectPath: string): Promise<void> {
    const timer = metrics.startTimer();
    const operation = 'deleteProject';

    try {
      logger.info('Deleting project', {
        adapter: this.type,
        operation,
        projectPath,
      });

      await this.delegate.deleteProject(projectPath);

      metrics.increment('adapter.operation.success', {
        adapter: this.type,
        operation,
      });
      timer.end({ adapter: this.type, operation, status: 'success' });

      logger.info('Project deleted successfully', {
        adapter: this.type,
        operation,
        projectPath,
      });
    } catch (error) {
      metrics.increment('adapter.operation.error', {
        adapter: this.type,
        operation,
        errorType: error instanceof Error ? error.constructor.name : 'Unknown',
      });
      timer.end({ adapter: this.type, operation, status: 'error' });

      logger.error('Failed to delete project', {
        adapter: this.type,
        operation,
        projectPath,
        error,
      });
      throw error;
    }
  }
}
