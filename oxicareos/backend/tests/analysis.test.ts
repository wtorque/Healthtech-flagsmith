import { describe, expect, it } from 'vitest';
import { analyzeExperiment, compareProportions, normalCdf, quantile } from '../src/lib/experiments/analysis';
import { REPORT_ACCESS_EXPERIMENT as EXP } from '../src/lib/experiments/registry';

const t = (min: number) => new Date(Date.UTC(2026, 10, 1, 10, min));

describe('normalCdf', () => {
  it('matches known values', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
  });
});

describe('compareProportions', () => {
  it('computes a two-proportion z-test', () => {
    // A: 40/100, B: 60/100 → pooled p = 0.5, SE = sqrt(0.25 * 0.02) = 0.0707, z = 2.828
    const c = compareProportions(40, 100, 60, 100, 30);
    expect(c.absoluteDifference).toBeCloseTo(0.2, 6);
    expect(c.relativeLift).toBeCloseTo(0.5, 6);
    expect(c.zScore).toBeCloseTo(2.828, 2);
    expect(c.pValue).toBeCloseTo(0.0047, 3);
    expect(c.significant).toBe(true);
    expect(c.ci95![0]).toBeGreaterThan(0);
  });

  it('never declares significance below the minimum sample', () => {
    const c = compareProportions(1, 10, 9, 10, 30);
    expect(c.sampleSufficient).toBe(false);
    expect(c.significant).toBe(false);
  });

  it('handles empty arms', () => {
    const c = compareProportions(0, 0, 3, 5, 30);
    expect(c.pValue).toBeNull();
    expect(c.significant).toBe(false);
  });
});

describe('quantile', () => {
  it('interpolates', () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(quantile([10, 20, 30, 40], 0.5)).toBe(25);
  });
});

describe('analyzeExperiment', () => {
  const assignments = [
    { subjectId: 'a1', variant: 'A', assignedAt: t(0) },
    { subjectId: 'a2', variant: 'A', assignedAt: t(0) },
    { subjectId: 'a3', variant: 'A', assignedAt: t(0) }, // assigned, never exposed
    { subjectId: 'b1', variant: 'B', assignedAt: t(1) },
    { subjectId: 'b2', variant: 'B', assignedAt: t(1) },
  ];
  const events = [
    { subjectId: 'a1', variant: 'A', eventName: 'exposure', occurredAt: t(2) },
    { subjectId: 'a2', variant: 'A', eventName: 'exposure', occurredAt: t(2) },
    { subjectId: 'a1', variant: 'A', eventName: 'report_access_completed', occurredAt: t(6) },
    { subjectId: 'a1', variant: 'A', eventName: 'report_access_completed', occurredAt: t(7) }, // repeat, counted once
    { subjectId: 'a2', variant: 'A', eventName: 'report_access_failed', occurredAt: t(3) },
    { subjectId: 'a3', variant: 'A', eventName: 'report_access_completed', occurredAt: t(3) }, // not exposed → ignored
    { subjectId: 'b1', variant: 'B', eventName: 'exposure', occurredAt: t(2) },
    { subjectId: 'b2', variant: 'B', eventName: 'exposure', occurredAt: t(2) },
    { subjectId: 'b1', variant: 'B', eventName: 'report_access_completed', occurredAt: t(3) },
    { subjectId: 'b2', variant: 'B', eventName: 'report_access_completed', occurredAt: t(1) }, // before exposure → ignored
    { subjectId: 'b2', variant: 'B', eventName: 'report_search_used', occurredAt: t(3) },
  ];

  const r = analyzeExperiment(EXP, assignments, events, t(60));

  it('counts assigned, exposed and converted subjects', () => {
    expect(r.variants.A).toMatchObject({ assigned: 3, exposed: 2, converted: 1, subjectsWithFailure: 1, failureEvents: 1 });
    expect(r.variants.B).toMatchObject({ assigned: 2, exposed: 2, converted: 1, searchUsers: 1 });
    expect(r.variants.A.conversionRate).toBe(0.5);
    expect(r.variants.A.failureRate).toBe(0.5);
  });

  it('measures time from first exposure to first completion', () => {
    expect(r.variants.A.medianTimeToAccessMs).toBe(4 * 60_000);
    expect(r.variants.B.medianTimeToAccessMs).toBe(60_000);
  });

  it('refuses to interpret an underpowered experiment', () => {
    expect(r.comparison.sampleSufficient).toBe(false);
    expect(r.interpretation).toMatch(/^Insufficient data/);
  });

  it('reports duration', () => {
    expect(r.firstAssignmentAt).toEqual(t(0));
    expect(r.durationDays).toBeCloseTo(60 / 1440, 6);
  });
});
