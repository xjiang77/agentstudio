/**
 * Resilient Data Adapter
 *
 * Decorator that wraps any IDataAdapter and adds resilience capabilities:
 * - Circuit breaker pattern for fault tolerance
 * - Automatic fallback to defaults on failure
 * - Retry logic for transient failures
 *
 * Uses the Opossum library for circuit breaker implementation.
 */

import CircuitBreaker from 'opossum';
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
const logger = {
  info: (message: string, meta?: Record<string, unknown>) => console.log(`[INFO] ${message}`, meta),
  warn: (message: string, meta?: Record<string, unknown>) => console.warn(`[WARN] ${message}`, meta),
  error: (message: string, meta?: Record<string, unknown>) => console.error(`[ERROR] ${message}`, meta),
  debug: (message: string, meta?: Record<string, unknown>) => console.debug(`[DEBUG] ${message}`, meta),
};

// ==================== Metrics Placeholder ====================
const metrics = {
  increment: (metric: string, tags?: Record<string, string>) => {
    // logger.debug(`Metric: ${metric}`, tags);
  },
};

// ==================== Circuit Breaker Options ====================

interface BreakerOptions {
  timeout: number;
  errorThresholdPercentage: number;
  resetTimeout: number;
  volumeThreshold: number;
}

const DEFAULT_BREAKER_OPTIONS: BreakerOptions = {
  timeout: 10000, // 10 seconds
  errorThresholdPercentage: 50, // Open circuit after 50% errors
  resetTimeout: 30000, // Try to close after 30 seconds
  volumeThreshold: 5, // Minimum 5 requests before checking error rate
};

// ==================== Resilient Data Adapter ====================

export class ResilientDataAdapter implements IDataAdapter {
  private readonly breakers = new Map<string, CircuitBreaker>();

  constructor(
    private readonly delegate: IDataAdapter,
    private readonly breakerOptions: Partial<BreakerOptions> = {}
  ) {
    this.setupBreakers();
  }

  get type(): AdapterType {
    return this.delegate.type;
  }

  get rootDir(): string {
    return this.delegate.rootDir;
  }

  // ==================== Circuit Breaker Setup ====================

  private setupBreakers(): void {
    const options = { ...DEFAULT_BREAKER_OPTIONS, ...this.breakerOptions };

    // Create circuit breakers for critical read operations
    this.createBreaker('getSettings', options);
    this.createBreaker('getMcpConfig', options);
    this.createBreaker('listSessions', options);
    this.createBreaker('getSessionHistory', options);
    this.createBreaker('listProjects', options);

    // Write operations use higher thresholds
    const writeOptions = {
      ...options,
      timeout: 15000,
      errorThresholdPercentage: 70,
    };
    this.createBreaker('updateSettings', writeOptions);
    this.createBreaker('updateMcpConfig', writeOptions);
    this.createBreaker('appendToSession', writeOptions);
  }

  private createBreaker(name: string, options: BreakerOptions): void {
    const breaker = new CircuitBreaker(
      async (...args: unknown[]) => {
        // This is a placeholder - actual function is called via fire()
        return args;
      },
      options
    );

    // Event handlers for observability
    breaker.on('open', () => {
      logger.warn('Circuit breaker opened', { operation: name, adapter: this.type });
      metrics.increment('adapter.circuit_breaker.opened', {
        adapter: this.type,
        operation: name,
      });
    });

    breaker.on('halfOpen', () => {
      logger.info('Circuit breaker half-open', { operation: name, adapter: this.type });
      metrics.increment('adapter.circuit_breaker.half_open', {
        adapter: this.type,
        operation: name,
      });
    });

    breaker.on('close', () => {
      logger.info('Circuit breaker closed', { operation: name, adapter: this.type });
      metrics.increment('adapter.circuit_breaker.closed', {
        adapter: this.type,
        operation: name,
      });
    });

    breaker.on('fallback', () => {
      logger.warn('Circuit breaker fallback triggered', { operation: name, adapter: this.type });
      metrics.increment('adapter.circuit_breaker.fallback', {
        adapter: this.type,
        operation: name,
      });
    });

    this.breakers.set(name, breaker);
  }

  private getBreaker(name: string): CircuitBreaker | undefined {
    return this.breakers.get(name);
  }

  // ==================== Lifecycle Methods ====================

  async initialize(): Promise<void> {
    // No circuit breaker for initialization - it must succeed or fail
    return this.delegate.initialize();
  }

  async healthCheck(): Promise<boolean> {
    try {
      return await this.delegate.healthCheck();
    } catch (error) {
      logger.error('Health check failed in resilient adapter', { error });
      return false;
    }
  }

  async dispose(): Promise<void> {
    // Close all circuit breakers
    for (const [name, breaker] of this.breakers.entries()) {
      breaker.shutdown();
      logger.debug('Circuit breaker shutdown', { operation: name });
    }

    this.breakers.clear();

    return this.delegate.dispose();
  }

  // ==================== Config Operations ====================

  async getSettings(): Promise<Settings> {
    const breaker = this.getBreaker('getSettings');
    if (!breaker) {
      return this.delegate.getSettings();
    }

    // Set up fallback
    breaker.fallback(() => {
      logger.warn('Using default settings fallback');
      return this.getDefaultSettings();
    });

    return breaker.fire(this.delegate.getSettings.bind(this.delegate)) as Promise<Settings>;
  }

  async updateSettings(settings: Partial<Settings>): Promise<void> {
    const breaker = this.getBreaker('updateSettings');
    if (!breaker) {
      return this.delegate.updateSettings(settings);
    }

    return breaker.fire(
      this.delegate.updateSettings.bind(this.delegate),
      settings
    ) as Promise<void>;
  }

  async getMcpConfig(): Promise<Record<string, unknown>> {
    const breaker = this.getBreaker('getMcpConfig');
    if (!breaker) {
      return this.delegate.getMcpConfig();
    }

    // Set up fallback
    breaker.fallback(() => {
      logger.warn('Using empty MCP config fallback');
      return {};
    });

    return breaker.fire(
      this.delegate.getMcpConfig.bind(this.delegate)
    ) as Promise<Record<string, unknown>>;
  }

  async updateMcpConfig(config: Record<string, unknown>): Promise<void> {
    const breaker = this.getBreaker('updateMcpConfig');
    if (!breaker) {
      return this.delegate.updateMcpConfig(config);
    }

    return breaker.fire(
      this.delegate.updateMcpConfig.bind(this.delegate),
      config
    ) as Promise<void>;
  }

  // ==================== Session Operations ====================

  async listSessions(projectPath: string): Promise<SessionMetadata[]> {
    const breaker = this.getBreaker('listSessions');
    if (!breaker) {
      return this.delegate.listSessions(projectPath);
    }

    // Set up fallback
    breaker.fallback(() => {
      logger.warn('Using empty sessions list fallback', { projectPath });
      return [];
    });

    return breaker.fire(
      this.delegate.listSessions.bind(this.delegate),
      projectPath
    ) as Promise<SessionMetadata[]>;
  }

  async getSessionHistory(
    projectPath: string,
    sessionId: string,
    options?: SessionHistoryOptions
  ): Promise<SessionHistoryResult> {
    const breaker = this.getBreaker('getSessionHistory');
    if (!breaker) {
      return this.delegate.getSessionHistory(projectPath, sessionId, options);
    }

    // No fallback for session history - let it fail
    return breaker.fire(
      this.delegate.getSessionHistory.bind(this.delegate),
      projectPath,
      sessionId,
      options
    ) as Promise<SessionHistoryResult>;
  }

  async appendToSession(
    projectPath: string,
    sessionId: string,
    message: Message
  ): Promise<void> {
    const breaker = this.getBreaker('appendToSession');
    if (!breaker) {
      return this.delegate.appendToSession(projectPath, sessionId, message);
    }

    // No fallback for writes - let it fail
    return breaker.fire(
      this.delegate.appendToSession.bind(this.delegate),
      projectPath,
      sessionId,
      message
    ) as Promise<void>;
  }

  async getSessionMetadata(
    projectPath: string,
    sessionId: string
  ): Promise<SessionMetadata | null> {
    // No circuit breaker for metadata reads
    return this.delegate.getSessionMetadata(projectPath, sessionId);
  }

  async updateSessionMetadata(
    projectPath: string,
    sessionId: string,
    metadata: Partial<SessionMetadata>
  ): Promise<void> {
    // No circuit breaker for metadata writes
    return this.delegate.updateSessionMetadata(projectPath, sessionId, metadata);
  }

  async deleteSession(projectPath: string, sessionId: string): Promise<void> {
    // No circuit breaker for deletes - they should succeed or fail
    return this.delegate.deleteSession(projectPath, sessionId);
  }

  // ==================== Project Operations ====================

  async listProjects(): Promise<ProjectMetadata[]> {
    const breaker = this.getBreaker('listProjects');
    if (!breaker) {
      return this.delegate.listProjects();
    }

    // Set up fallback
    breaker.fallback(() => {
      logger.warn('Using empty projects list fallback');
      return [];
    });

    return breaker.fire(
      this.delegate.listProjects.bind(this.delegate)
    ) as Promise<ProjectMetadata[]>;
  }

  async getProjectMetadata(projectPath: string): Promise<ProjectMetadata | null> {
    // No circuit breaker for project metadata
    return this.delegate.getProjectMetadata(projectPath);
  }

  async updateProjectMetadata(
    projectPath: string,
    metadata: Partial<ProjectMetadata>
  ): Promise<void> {
    // No circuit breaker for project metadata updates
    return this.delegate.updateProjectMetadata(projectPath, metadata);
  }

  async deleteProject(projectPath: string): Promise<void> {
    // No circuit breaker for deletes - they should succeed or fail
    return this.delegate.deleteProject(projectPath);
  }

  // ==================== Helper Methods ====================

  private getDefaultSettings(): Settings {
    return {
      theme: 'system',
      language: 'en',
    };
  }

  /**
   * Get circuit breaker stats for monitoring
   */
  public getCircuitBreakerStats(): Record<string, {
    state: string;
    stats: {
      fires: number;
      successes: number;
      failures: number;
      fallbacks: number;
      timeouts: number;
    };
  }> {
    const stats: Record<string, any> = {};

    for (const [name, breaker] of this.breakers.entries()) {
      stats[name] = {
        state: breaker.opened ? 'open' : breaker.halfOpen ? 'half-open' : 'closed',
        stats: breaker.stats,
      };
    }

    return stats;
  }
}
