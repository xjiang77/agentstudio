/**
 * Feature Flags System
 *
 * Enables gradual rollout and A/B testing for new features like CodeBuddy adapter.
 * Supports:
 * - User-based targeting
 * - Percentage-based rollout
 * - Environment-based flags
 * - Dynamic flag evaluation
 */

import crypto from 'crypto';
import fs from 'fs-extra';
import path from 'path';

// ==================== Types ====================

export interface RolloutStage {
  /**
   * Stage name (e.g., 'beta', 'production')
   */
  name: string;

  /**
   * Percentage of users to enable (0-100)
   */
  percentage: number;

  /**
   * Specific user IDs to enable
   */
  users?: string[];

  /**
   * Environment requirement (optional)
   */
  environment?: 'development' | 'staging' | 'production';
}

export interface FeatureFlagConfig {
  /**
   * Flag name
   */
  name: string;

  /**
   * Flag description
   */
  description: string;

  /**
   * Default value (when no rollout stages match)
   */
  default: boolean;

  /**
   * Rollout stages
   */
  rollout: RolloutStage[];

  /**
   * Kill switch - overrides all other settings
   */
  enabled: boolean;
}

export interface EvaluationContext {
  /**
   * User identifier (e.g., email, user ID)
   */
  userId?: string;

  /**
   * Current environment
   */
  environment?: 'development' | 'staging' | 'production';

  /**
   * Additional attributes for targeting
   */
  [key: string]: unknown;
}

export interface FeatureFlagsConfig {
  flags: Record<string, FeatureFlagConfig>;
}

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

// ==================== Feature Flags ====================

export class FeatureFlags {
  private static instance: FeatureFlags | null = null;
  private config: FeatureFlagsConfig;
  private configPath: string;
  private lastLoadTime = 0;
  private readonly RELOAD_INTERVAL = 60000; // 1 minute

  private constructor(configPath?: string) {
    this.configPath = configPath || this.getDefaultConfigPath();
    this.config = this.loadConfig();
  }

  /**
   * Get singleton instance
   */
  static getInstance(configPath?: string): FeatureFlags {
    if (!FeatureFlags.instance) {
      FeatureFlags.instance = new FeatureFlags(configPath);
    }
    return FeatureFlags.instance;
  }

  /**
   * Reset singleton (for testing)
   */
  static reset(): void {
    FeatureFlags.instance = null;
  }

  /**
   * Evaluate if a feature flag is enabled
   */
  async isEnabled(flagName: string, context: EvaluationContext = {}): Promise<boolean> {
    // Reload config if needed
    await this.reloadIfNeeded();

    const flagConfig = this.config.flags[flagName];

    if (!flagConfig) {
      logger.warn('Feature flag not found', { flagName });
      metrics.increment('feature_flags.not_found', { flag: flagName });
      return false;
    }

    // Check kill switch first
    if (!flagConfig.enabled) {
      metrics.increment('feature_flags.disabled', { flag: flagName });
      return false;
    }

    // Evaluate rollout stages
    for (const stage of flagConfig.rollout) {
      // Check environment constraint
      if (stage.environment && context.environment !== stage.environment) {
        continue;
      }

      // Check specific users
      if (stage.users && context.userId && stage.users.includes(context.userId)) {
        metrics.increment('feature_flags.enabled', {
          flag: flagName,
          reason: 'user_targeted',
        });
        return true;
      }

      // Check percentage rollout
      if (stage.percentage > 0) {
        const hash = this.hashContext(flagName, context);
        if (hash % 100 < stage.percentage) {
          metrics.increment('feature_flags.enabled', {
            flag: flagName,
            reason: 'percentage_rollout',
            stage: stage.name,
          });
          return true;
        }
      }
    }

    // Return default if no stages matched
    metrics.increment('feature_flags.evaluated', {
      flag: flagName,
      result: flagConfig.default.toString(),
    });
    return flagConfig.default;
  }

  /**
   * Get all feature flags and their current state
   */
  getAllFlags(context: EvaluationContext = {}): Record<string, boolean> {
    const result: Record<string, boolean> = {};

    for (const flagName of Object.keys(this.config.flags)) {
      // Synchronous approximation for batch queries
      const flagConfig = this.config.flags[flagName];
      result[flagName] = flagConfig.enabled && this.evaluateSync(flagName, context);
    }

    return result;
  }

  /**
   * Reload configuration from disk
   */
  async reload(): Promise<void> {
    logger.info('Reloading feature flags configuration');
    this.config = this.loadConfig();
    this.lastLoadTime = Date.now();
  }

  // ==================== Private Methods ====================

  private async reloadIfNeeded(): Promise<void> {
    const now = Date.now();
    if (now - this.lastLoadTime > this.RELOAD_INTERVAL) {
      await this.reload();
    }
  }

  private loadConfig(): FeatureFlagsConfig {
    try {
      if (fs.existsSync(this.configPath)) {
        const data = fs.readJsonSync(this.configPath);
        logger.info('Loaded feature flags configuration', { path: this.configPath });
        return data;
      } else {
        logger.warn('Feature flags config not found, using defaults', {
          path: this.configPath,
        });
        return this.getDefaultConfig();
      }
    } catch (error) {
      logger.error('Failed to load feature flags config', { error, path: this.configPath });
      return this.getDefaultConfig();
    }
  }

  private getDefaultConfigPath(): string {
    // Look for config in project root
    const projectRoot = process.cwd();
    return path.join(projectRoot, 'config', 'feature-flags.json');
  }

  private getDefaultConfig(): FeatureFlagsConfig {
    return {
      flags: {
        use_codebuddy_adapter: {
          name: 'use_codebuddy_adapter',
          description: 'Enable CodeBuddy adapter instead of Claude Code adapter',
          default: false,
          enabled: true,
          rollout: [
            {
              name: 'development',
              percentage: 100,
              environment: 'development',
            },
            {
              name: 'canary',
              percentage: 5,
              environment: 'production',
            },
          ],
        },
        enable_jsonl_pagination: {
          name: 'enable_jsonl_pagination',
          description: 'Enable pagination for JSONL session history',
          default: false,
          enabled: true,
          rollout: [
            {
              name: 'production',
              percentage: 100,
            },
          ],
        },
        enable_circuit_breaker: {
          name: 'enable_circuit_breaker',
          description: 'Enable circuit breaker for adapter operations',
          default: false,
          enabled: true,
          rollout: [
            {
              name: 'production',
              percentage: 100,
            },
          ],
        },
      },
    };
  }

  /**
   * Hash context for consistent percentage-based rollout
   */
  private hashContext(flagName: string, context: EvaluationContext): number {
    const key = `${flagName}:${context.userId || 'anonymous'}`;
    const hash = crypto.createHash('md5').update(key).digest('hex');
    return parseInt(hash.substring(0, 8), 16);
  }

  /**
   * Synchronous evaluation (for batch queries)
   */
  private evaluateSync(flagName: string, context: EvaluationContext): boolean {
    const flagConfig = this.config.flags[flagName];

    if (!flagConfig || !flagConfig.enabled) {
      return false;
    }

    // Check rollout stages
    for (const stage of flagConfig.rollout) {
      if (stage.environment && context.environment !== stage.environment) {
        continue;
      }

      if (stage.users && context.userId && stage.users.includes(context.userId)) {
        return true;
      }

      if (stage.percentage > 0) {
        const hash = this.hashContext(flagName, context);
        if (hash % 100 < stage.percentage) {
          return true;
        }
      }
    }

    return flagConfig.default;
  }

  /**
   * Override a flag temporarily (for testing)
   */
  setOverride(flagName: string, value: boolean): void {
    if (!this.config.flags[flagName]) {
      logger.warn('Cannot override non-existent flag', { flagName });
      return;
    }

    this.config.flags[flagName].default = value;
    this.config.flags[flagName].enabled = value;
    logger.info('Feature flag override set', { flagName, value });
  }

  /**
   * Clear all overrides
   */
  clearOverrides(): void {
    this.config = this.loadConfig();
    logger.info('Feature flag overrides cleared');
  }
}

// ==================== Convenience Functions ====================

/**
 * Check if CodeBuddy adapter should be used
 */
export async function shouldUseCodeBuddyAdapter(context?: EvaluationContext): Promise<boolean> {
  const flags = FeatureFlags.getInstance();
  return flags.isEnabled('use_codebuddy_adapter', context);
}

/**
 * Get environment from NODE_ENV
 */
export function getCurrentEnvironment(): 'development' | 'staging' | 'production' {
  const env = process.env.NODE_ENV?.toLowerCase();
  if (env === 'production') return 'production';
  if (env === 'staging') return 'staging';
  return 'development';
}
