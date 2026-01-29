/**
 * Adapter Factory
 *
 * Factory for creating and initializing data adapters with proper decorators.
 * Supports:
 * - Feature flag-based adapter selection
 * - Automatic decorator wrapping (Observable, Resilient)
 * - Singleton pattern with lazy initialization
 * - Health monitoring
 */

import type { IDataAdapter } from './types.js';
import { CodeBuddyDataAdapter } from './CodeBuddyDataAdapter.js';
import { ObservableDataAdapter } from './ObservableDataAdapter.js';
import { ResilientDataAdapter } from './ResilientDataAdapter.js';
import { FeatureFlags, getCurrentEnvironment } from './FeatureFlags.js';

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
  gauge: (metric: string, value: number, tags?: Record<string, string>) => {
    // logger.debug(`Gauge: ${metric} = ${value}`, tags);
  },
};

// ==================== Adapter Factory ====================

/**
 * Placeholder for Claude Code adapter (to be implemented)
 */
class ClaudeCodeDataAdapter implements IDataAdapter {
  readonly type = 'claude-code' as const;
  readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = rootDir || process.env.HOME + '/.claude';
  }

  async initialize(): Promise<void> {
    logger.info('Claude Code adapter initialized (placeholder)');
  }

  async healthCheck(): Promise<boolean> {
    return true;
  }

  async dispose(): Promise<void> {
    logger.info('Claude Code adapter disposed (placeholder)');
  }

  // Stub implementations for IConfigAdapter
  async getSettings() {
    return { theme: 'system' as const, language: 'en' };
  }

  async updateSettings(_settings: any): Promise<void> {}

  async getMcpConfig() {
    return {};
  }

  async updateMcpConfig(_config: any): Promise<void> {}

  // Stub implementations for ISessionAdapter
  async listSessions(_projectPath: string) {
    return [];
  }

  async getSessionHistory(_projectPath: string, _sessionId: string, _options?: any) {
    return { messages: [], totalCount: 0, hasMore: false };
  }

  async appendToSession(_projectPath: string, _sessionId: string, _message: any): Promise<void> {}

  async getSessionMetadata(_projectPath: string, _sessionId: string) {
    return null;
  }

  async updateSessionMetadata(_projectPath: string, _sessionId: string, _metadata: any): Promise<void> {}

  async deleteSession(_projectPath: string, _sessionId: string): Promise<void> {}

  // Stub implementations for IProjectAdapter
  async listProjects() {
    return [];
  }

  async getProjectMetadata(_projectPath: string) {
    return null;
  }

  async updateProjectMetadata(_projectPath: string, _metadata: any): Promise<void> {}

  async deleteProject(_projectPath: string): Promise<void> {}
}

// ==================== Factory ====================

let adapterInstance: IDataAdapter | null = null;
let initializationPromise: Promise<IDataAdapter> | null = null;

/**
 * Get the data adapter singleton instance
 */
export async function getDataAdapter(): Promise<IDataAdapter> {
  // Return existing instance if available
  if (adapterInstance) {
    return adapterInstance;
  }

  // Return in-progress initialization
  if (initializationPromise) {
    return initializationPromise;
  }

  // Start initialization
  initializationPromise = createAndInitializeAdapter();

  try {
    adapterInstance = await initializationPromise;
    return adapterInstance;
  } finally {
    initializationPromise = null;
  }
}

/**
 * Create and initialize adapter with proper decorators
 */
async function createAndInitializeAdapter(): Promise<IDataAdapter> {
  const startTime = Date.now();

  try {
    logger.info('Creating data adapter');

    // Get feature flags
    const flags = FeatureFlags.getInstance();
    const environment = getCurrentEnvironment();

    // Determine which adapter to use
    const useCodeBuddy = await flags.isEnabled('use_codebuddy_adapter', {
      environment,
    });

    logger.info('Adapter selection based on feature flags', {
      useCodeBuddy,
      environment,
    });

    // Create base adapter
    let adapter: IDataAdapter;

    if (useCodeBuddy) {
      logger.info('Creating CodeBuddy adapter');
      adapter = new CodeBuddyDataAdapter();
      metrics.increment('adapter.created', { type: 'code-buddy' });
    } else {
      logger.info('Creating Claude Code adapter');
      adapter = new ClaudeCodeDataAdapter();
      metrics.increment('adapter.created', { type: 'claude-code' });
    }

    // Wrap with Observable decorator if enabled
    const enableObservable = await flags.isEnabled('enable_observable_adapter', {
      environment,
    });

    if (enableObservable) {
      logger.info('Wrapping adapter with Observable decorator');
      adapter = new ObservableDataAdapter(adapter);
    }

    // Wrap with Resilient decorator if enabled
    const enableCircuitBreaker = await flags.isEnabled('enable_circuit_breaker', {
      environment,
    });

    if (enableCircuitBreaker) {
      logger.info('Wrapping adapter with Resilient decorator');
      adapter = new ResilientDataAdapter(adapter);
    }

    // Initialize the adapter
    logger.info('Initializing adapter', { type: adapter.type });
    await adapter.initialize();

    // Perform health check
    const isHealthy = await adapter.healthCheck();
    if (!isHealthy) {
      throw new Error('Adapter health check failed after initialization');
    }

    const duration = Date.now() - startTime;
    logger.info('Data adapter created and initialized successfully', {
      type: adapter.type,
      duration,
    });

    metrics.increment('adapter.initialized', { type: adapter.type });
    metrics.gauge('adapter.initialization_duration_ms', duration, { type: adapter.type });

    return adapter;

  } catch (error) {
    logger.error('Failed to create and initialize adapter', { error });
    metrics.increment('adapter.initialization_failed');
    throw error;
  }
}

/**
 * Reset adapter singleton (for testing or hot reload)
 */
export async function resetAdapter(): Promise<void> {
  if (adapterInstance) {
    logger.info('Resetting adapter singleton');

    try {
      await adapterInstance.dispose();
    } catch (error) {
      logger.error('Error disposing adapter during reset', { error });
    }

    adapterInstance = null;
    initializationPromise = null;

    logger.info('Adapter singleton reset complete');
  }
}

/**
 * Get adapter health status
 */
export async function getAdapterHealth(): Promise<{
  initialized: boolean;
  healthy: boolean;
  type?: string;
  rootDir?: string;
}> {
  if (!adapterInstance) {
    return {
      initialized: false,
      healthy: false,
    };
  }

  try {
    const healthy = await adapterInstance.healthCheck();
    return {
      initialized: true,
      healthy,
      type: adapterInstance.type,
      rootDir: adapterInstance.rootDir,
    };
  } catch (error) {
    logger.error('Health check failed', { error });
    return {
      initialized: true,
      healthy: false,
      type: adapterInstance.type,
      rootDir: adapterInstance.rootDir,
    };
  }
}

/**
 * Force refresh adapter (useful for feature flag changes)
 */
export async function refreshAdapter(): Promise<IDataAdapter> {
  await resetAdapter();
  return getDataAdapter();
}
