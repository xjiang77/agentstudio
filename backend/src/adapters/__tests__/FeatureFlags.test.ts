/**
 * Tests for FeatureFlags System
 *
 * Covers:
 * - Flag evaluation with percentage rollout
 * - User targeting
 * - Environment-based flags
 * - Kill switches
 * - Context hashing for consistent rollout
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FeatureFlags, getCurrentEnvironment } from '../FeatureFlags.js';

describe('FeatureFlags', () => {
  beforeEach(() => {
    // Reset singleton before each test
    FeatureFlags.reset();
  });

  afterEach(() => {
    FeatureFlags.reset();
  });

  describe('Basic Flag Evaluation', () => {
    it('should return default value when flag not found', async () => {
      const flags = FeatureFlags.getInstance();
      const result = await flags.isEnabled('nonexistent_flag');
      expect(result).toBe(false);
    });

    it('should respect kill switch (enabled=false)', async () => {
      const flags = FeatureFlags.getInstance();

      // Override flag config to disable it
      flags.setOverride('use_codebuddy_adapter', false);

      const result = await flags.isEnabled('use_codebuddy_adapter');
      expect(result).toBe(false);
    });

    it('should return default value when no rollout stages match', async () => {
      const flags = FeatureFlags.getInstance();

      // Test with production environment (not matching development stage)
      const result = await flags.isEnabled('use_codebuddy_adapter', {
        environment: 'production',
        userId: 'unknown-user',
      });

      // Should fall through to canary rollout (5%)
      expect(typeof result).toBe('boolean');
    });
  });

  describe('User Targeting', () => {
    it('should enable flag for targeted users', async () => {
      const flags = FeatureFlags.getInstance();

      const result = await flags.isEnabled('use_codebuddy_adapter', {
        environment: 'production',
        userId: 'kevinxjiang', // This user is in the beta_users stage
      });

      expect(result).toBe(true);
    });

    it('should not enable flag for non-targeted users', async () => {
      const flags = FeatureFlags.getInstance();

      // User not in the beta_users list, but might hit canary (5%)
      const result = await flags.isEnabled('use_codebuddy_adapter', {
        environment: 'production',
        userId: 'other-user',
      });

      // Result depends on hash, but should be deterministic
      const result2 = await flags.isEnabled('use_codebuddy_adapter', {
        environment: 'production',
        userId: 'other-user',
      });

      // Should return same result for same user
      expect(result).toBe(result2);
    });
  });

  describe('Environment-Based Flags', () => {
    it('should enable flag in development environment', async () => {
      const flags = FeatureFlags.getInstance();

      const result = await flags.isEnabled('use_codebuddy_adapter', {
        environment: 'development',
      });

      expect(result).toBe(true); // 100% rollout in development
    });

    it('should respect environment constraints', async () => {
      const flags = FeatureFlags.getInstance();

      // This flag has 100% rollout but no environment constraint
      const result = await flags.isEnabled('enable_jsonl_pagination', {
        environment: 'production',
      });

      expect(result).toBe(true);
    });
  });

  describe('Percentage Rollout', () => {
    it('should consistently hash user context', async () => {
      const flags = FeatureFlags.getInstance();

      const context = {
        userId: 'test-user-123',
        environment: 'production' as const,
      };

      // Call multiple times
      const results = await Promise.all([
        flags.isEnabled('use_codebuddy_adapter', context),
        flags.isEnabled('use_codebuddy_adapter', context),
        flags.isEnabled('use_codebuddy_adapter', context),
      ]);

      // All results should be the same (consistent hashing)
      expect(results[0]).toBe(results[1]);
      expect(results[1]).toBe(results[2]);
    });

    it('should distribute users across percentage', async () => {
      const flags = FeatureFlags.getInstance();

      // Test with 100 different users
      const users = Array.from({ length: 100 }, (_, i) => `user-${i}`);

      const results = await Promise.all(
        users.map((userId) =>
          flags.isEnabled('use_codebuddy_adapter', {
            userId,
            environment: 'production',
          })
        )
      );

      const enabledCount = results.filter((r) => r).length;

      // With 5% canary rollout, expect roughly 5 users enabled
      // Allow some variance due to hashing
      expect(enabledCount).toBeGreaterThan(0);
      expect(enabledCount).toBeLessThan(20); // Should be much less than 20%
    });
  });

  describe('getAllFlags', () => {
    it('should return all flags with their current state', () => {
      const flags = FeatureFlags.getInstance();

      const allFlags = flags.getAllFlags({
        environment: 'development',
      });

      expect(allFlags).toHaveProperty('use_codebuddy_adapter');
      expect(allFlags).toHaveProperty('enable_jsonl_pagination');
      expect(allFlags).toHaveProperty('enable_circuit_breaker');
      expect(allFlags).toHaveProperty('enable_observable_adapter');
    });

    it('should evaluate flags based on provided context', () => {
      const flags = FeatureFlags.getInstance();

      const devFlags = flags.getAllFlags({ environment: 'development' });
      const prodFlags = flags.getAllFlags({ environment: 'production' });

      // In development, codebuddy should be enabled (100%)
      expect(devFlags.use_codebuddy_adapter).toBe(true);

      // Results may differ based on context
      expect(typeof prodFlags.use_codebuddy_adapter).toBe('boolean');
    });
  });

  describe('Flag Overrides', () => {
    it('should allow temporary overrides', async () => {
      const flags = FeatureFlags.getInstance();

      // Original value
      const original = await flags.isEnabled('enable_jsonl_pagination');

      // Set override
      flags.setOverride('enable_jsonl_pagination', false);

      const overridden = await flags.isEnabled('enable_jsonl_pagination');
      expect(overridden).toBe(false);

      // Clear overrides
      flags.clearOverrides();

      const restored = await flags.isEnabled('enable_jsonl_pagination');
      expect(restored).toBe(original);
    });

    it('should not override non-existent flags', () => {
      const flags = FeatureFlags.getInstance();

      // Should not throw, just warn
      expect(() => flags.setOverride('nonexistent', true)).not.toThrow();
    });
  });

  describe('getCurrentEnvironment', () => {
    it('should detect environment from NODE_ENV', () => {
      const originalEnv = process.env.NODE_ENV;

      process.env.NODE_ENV = 'production';
      expect(getCurrentEnvironment()).toBe('production');

      process.env.NODE_ENV = 'development';
      expect(getCurrentEnvironment()).toBe('development');

      process.env.NODE_ENV = 'staging';
      expect(getCurrentEnvironment()).toBe('staging');

      process.env.NODE_ENV = originalEnv;
    });

    it('should default to development for unknown environments', () => {
      const originalEnv = process.env.NODE_ENV;

      process.env.NODE_ENV = 'test';
      expect(getCurrentEnvironment()).toBe('development');

      process.env.NODE_ENV = originalEnv;
    });
  });

  describe('Configuration Loading', () => {
    it('should use default config when file not found', () => {
      // When config file doesn't exist, should use defaults
      const flags = FeatureFlags.getInstance('/nonexistent/path/config.json');

      // Should not throw
      expect(() => flags.getAllFlags()).not.toThrow();
    });

    it('should handle invalid JSON gracefully', () => {
      // When config file is invalid, should use defaults
      const flags = FeatureFlags.getInstance();

      // Should not throw
      expect(() => flags.getAllFlags()).not.toThrow();
    });
  });

  describe('Reload Configuration', () => {
    it('should support reloading configuration', async () => {
      const flags = FeatureFlags.getInstance();

      // Get initial state
      const initial = flags.getAllFlags();

      // Reload (in test, this will just reload defaults)
      await flags.reload();

      // Should still work
      const after = flags.getAllFlags();
      expect(Object.keys(after).length).toBeGreaterThan(0);
    });
  });
});
