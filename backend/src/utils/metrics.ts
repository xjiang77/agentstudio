/**
 * Metrics Module
 *
 * Prometheus-based metrics collection for adapter operations and system health.
 */

import { Registry, Counter, Histogram, Gauge, collectDefaultMetrics } from 'prom-client';

// ==================== Prometheus Registry ====================

export const metricsRegistry = new Registry();

// Collect default metrics (memory, CPU, etc.)
collectDefaultMetrics({
  register: metricsRegistry,
  prefix: 'agentstudio_',
});

// ==================== Custom Metrics ====================

/**
 * Counter for adapter operations
 */
export const adapterOperationCounter = new Counter({
  name: 'agentstudio_adapter_operations_total',
  help: 'Total number of adapter operations',
  labelNames: ['adapter', 'operation', 'status', 'errorType'] as const,
  registers: [metricsRegistry],
});

/**
 * Histogram for adapter operation duration
 */
export const adapterOperationDuration = new Histogram({
  name: 'agentstudio_adapter_operation_duration_seconds',
  help: 'Duration of adapter operations in seconds',
  labelNames: ['adapter', 'operation', 'status'] as const,
  buckets: [0.01, 0.05, 0.1, 0.5, 1, 2, 5, 10],
  registers: [metricsRegistry],
});

/**
 * Gauge for adapter health status
 */
export const adapterHealthGauge = new Gauge({
  name: 'agentstudio_adapter_health',
  help: 'Adapter health status (1 = healthy, 0 = unhealthy)',
  labelNames: ['adapter'] as const,
  registers: [metricsRegistry],
});

/**
 * Counter for feature flag evaluations
 */
export const featureFlagEvaluations = new Counter({
  name: 'agentstudio_feature_flag_evaluations_total',
  help: 'Total number of feature flag evaluations',
  labelNames: ['flag', 'result', 'reason'] as const,
  registers: [metricsRegistry],
});

/**
 * Counter for circuit breaker events
 */
export const circuitBreakerEvents = new Counter({
  name: 'agentstudio_circuit_breaker_events_total',
  help: 'Total number of circuit breaker events',
  labelNames: ['adapter', 'operation', 'event'] as const,
  registers: [metricsRegistry],
});

/**
 * Histogram for session message count
 */
export const sessionMessageCount = new Histogram({
  name: 'agentstudio_session_message_count',
  help: 'Number of messages in session history requests',
  labelNames: ['adapter', 'operation'] as const,
  buckets: [1, 10, 50, 100, 500, 1000, 5000],
  registers: [metricsRegistry],
});

/**
 * Histogram for project/session list count
 */
export const listOperationCount = new Histogram({
  name: 'agentstudio_list_operation_count',
  help: 'Number of items returned by list operations',
  labelNames: ['adapter', 'operation', 'type'] as const,
  buckets: [1, 5, 10, 20, 50, 100, 200],
  registers: [metricsRegistry],
});

// ==================== Metrics Helper ====================

export interface MetricsTimer {
  end: (labels?: Record<string, string>) => void;
}

/**
 * Create a timer for measuring operation duration
 */
export function startTimer(): MetricsTimer {
  const start = Date.now();

  return {
    end: (labels?: Record<string, string>) => {
      const duration = (Date.now() - start) / 1000; // Convert to seconds

      if (labels?.adapter && labels?.operation) {
        adapterOperationDuration.observe(
          {
            adapter: labels.adapter,
            operation: labels.operation,
            status: labels.status || 'success',
          },
          duration
        );
      }
    },
  };
}

/**
 * Increment a counter metric
 */
export function incrementCounter(metric: string, labels?: Record<string, string>): void {
  // Map metric names to actual counters
  if (metric.includes('adapter.operation')) {
    adapterOperationCounter.inc({
      adapter: labels?.adapter || 'unknown',
      operation: labels?.operation || 'unknown',
      status: labels?.status || 'unknown',
      errorType: labels?.errorType || '',
    });
  } else if (metric.includes('feature_flag')) {
    featureFlagEvaluations.inc({
      flag: labels?.flag || 'unknown',
      result: labels?.result || 'unknown',
      reason: labels?.reason || 'unknown',
    });
  } else if (metric.includes('circuit_breaker')) {
    circuitBreakerEvents.inc({
      adapter: labels?.adapter || 'unknown',
      operation: labels?.operation || 'unknown',
      event: labels?.event || 'unknown',
    });
  }
}

/**
 * Observe a histogram metric
 */
export function observeHistogram(
  metric: string,
  value: number,
  labels?: Record<string, string>
): void {
  if (metric.includes('duration')) {
    // Already handled by startTimer
    return;
  } else if (metric.includes('message')) {
    sessionMessageCount.observe(
      {
        adapter: labels?.adapter || 'unknown',
        operation: labels?.operation || 'unknown',
      },
      value
    );
  } else if (metric.includes('count') && labels?.type) {
    listOperationCount.observe(
      {
        adapter: labels?.adapter || 'unknown',
        operation: labels?.operation || 'unknown',
        type: labels?.type || 'unknown',
      },
      value
    );
  }
}

/**
 * Set a gauge metric
 */
export function setGauge(metric: string, value: number, labels?: Record<string, string>): void {
  if (metric.includes('health')) {
    adapterHealthGauge.set(
      {
        adapter: labels?.adapter || 'unknown',
      },
      value
    );
  }
}

/**
 * Export metrics in Prometheus format
 */
export async function getMetrics(): Promise<string> {
  return metricsRegistry.metrics();
}

/**
 * Reset all metrics (for testing)
 */
export function resetMetrics(): void {
  metricsRegistry.resetMetrics();
}
