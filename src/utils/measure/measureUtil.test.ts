import { describe, it, expect } from 'vitest';
import {
  calculateHorizontalDistance,
  calculateBearing,
  computeMeasurement,
  computeElevationProfileStats,
} from './measureUtil';

describe('calculateHorizontalDistance', () => {
  it('同一点の距離が 0m になること', () => {
    expect(calculateHorizontalDistance(35.3606, 138.7274, 35.3606, 138.7274)).toBe(0);
  });

  it('富士山 - 槍ヶ岳 間の水平距離を正しく計算すること (約 140km ~ 150km)', () => {
    const dist = calculateHorizontalDistance(35.3606, 138.7274, 36.342, 137.6476);
    expect(dist).toBeGreaterThan(130000);
    expect(dist).toBeLessThan(160000);
  });
});

describe('calculateBearing', () => {
  it('真北への移動で方位角 0° または 360° を返すこと', () => {
    const brng = calculateBearing(35.0, 138.0, 36.0, 138.0);
    expect(brng).toBeCloseTo(0, 1);
  });

  it('真東への移動で方位角 90° を返すこと', () => {
    const brng = calculateBearing(35.0, 138.0, 35.0, 139.0);
    expect(brng).toBeCloseTo(90, 0);
  });
});

describe('computeMeasurement', () => {
  it('高低差と傾斜角を正しく算出すること', () => {
    const result = computeMeasurement(35.0, 138.0, 1000, 35.01, 138.0, 1100);
    expect(result.elevationDiff).toBe(100);
    expect(result.straightDistance).toBeGreaterThan(result.horizontalDistance);
    expect(result.slopeDeg).toBeGreaterThan(0);
  });
});

describe('computeElevationProfileStats', () => {
  it('標高配列から累積上り・下り・最高・最低標高を正確に算出すること', () => {
    const stats = computeElevationProfileStats([1200, 1500, 1420, 1800, 1650]);
    expect(stats.elevationGain).toBe(300 + 380); // 680
    expect(stats.elevationLoss).toBe(80 + 150);  // 230
    expect(stats.maxElevation).toBe(1800);
    expect(stats.minElevation).toBe(1200);
  });
});
