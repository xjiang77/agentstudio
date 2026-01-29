/**
 * Metrics API Routes
 *
 * Exposes Prometheus metrics and adapter health status
 */

import express from 'express';
import { getMetrics } from '../utils/metrics.js';
import { getAdapterHealth } from '../adapters/index.js';

const router = express.Router();

/**
 * GET /api/metrics
 * Returns Prometheus metrics in text format
 */
router.get('/', async (_req, res) => {
  try {
    const metrics = await getMetrics();
    res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(metrics);
  } catch (error) {
    console.error('Error fetching metrics:', error);
    res.status(500).json({ error: 'Failed to fetch metrics' });
  }
});

/**
 * GET /api/metrics/health
 * Returns adapter health status
 */
router.get('/health', async (_req, res) => {
  try {
    const health = await getAdapterHealth();
    res.json(health);
  } catch (error) {
    console.error('Error fetching adapter health:', error);
    res.status(500).json({ error: 'Failed to fetch adapter health' });
  }
});

export default router;
