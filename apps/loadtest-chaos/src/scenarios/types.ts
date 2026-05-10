/**
 * Common scenario shape — every chaos scenario is an async function
 * that takes a Context and returns a Report.
 */
import type { ScenarioMetrics } from '../metrics.js';

export interface ScenarioContext {
  apiBase: string;
  apiKey: string;
  roomId: string;
  metrics: ScenarioMetrics;
  durationSeconds: number;
}

export interface ScenarioReport {
  scenario: string;
  passed: boolean;
  summary: string;
  metrics: ReturnType<ScenarioMetrics['snapshot']>;
  observations: string[];
  /** Free-form details the scenario wants to surface — printed in the markdown report. */
  notes?: Record<string, unknown>;
}

export interface Scenario {
  key: string;
  description: string;
  run: (ctx: ScenarioContext) => Promise<ScenarioReport>;
}
