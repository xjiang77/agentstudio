/**
 * Data Adapters Module
 *
 * Exports all adapter-related types, implementations, and utilities
 */

// Types
export * from './types.js';

// Implementations
export { CodeBuddyDataAdapter } from './CodeBuddyDataAdapter.js';
export { ObservableDataAdapter } from './ObservableDataAdapter.js';
export { ResilientDataAdapter } from './ResilientDataAdapter.js';

// Feature Flags
export {
  FeatureFlags,
  shouldUseCodeBuddyAdapter,
  getCurrentEnvironment,
} from './FeatureFlags.js';
export type {
  RolloutStage,
  FeatureFlagConfig,
  EvaluationContext,
  FeatureFlagsConfig,
} from './FeatureFlags.js';

// Factory
export {
  getDataAdapter,
  resetAdapter,
  getAdapterHealth,
  refreshAdapter,
} from './AdapterFactory.js';
