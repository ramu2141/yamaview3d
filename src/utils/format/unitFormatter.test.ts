import { describe, it, expect } from 'vitest';
import {
  formatAzimuth,
  formatCoordinate,
  formatCoordPair,
  formatDistance,
  formatElevation,
  formatSignedElevation,
} from './unitFormatter';

describe('unitFormatter', () => {
  it('標高をメートル法・ヤードポンド法で正しく整形すること', () => {
    expect(formatElevation(3776, 'metric')).toBe('3,776 m');
    // 3776 * 3.280839895 = 12388.45... -> 12,388 ft
    expect(formatElevation(3776, 'imperial')).toBe('12,388 ft');
    expect(formatSignedElevation(120, 'metric')).toBe('+120 m');
    expect(formatSignedElevation(-45, 'metric')).toBe('-45 m');
  });

  it('距離をスケールと単位系に応じて正しく整形すること', () => {
    expect(formatDistance(450, 'metric')).toBe('450 m');
    expect(formatDistance(2500, 'metric')).toBe('2.50 km');
    expect(formatDistance(100, 'imperial')).toBe('328 ft');
    expect(formatDistance(1609.344, 'imperial')).toBe('1.00 mi');
  });

  it('座標を10進数および60進数（DMS・繰り上がり考慮）で整形すること', () => {
    expect(formatCoordinate(35.36, true, 'decimal')).toBe('35.3600° N');
    expect(formatCoordinate(-138.7274, false, 'decimal')).toBe('138.7274° W');
    // 35.36 = 35°21'36.0" N
    expect(formatCoordinate(35.36, true, 'dms')).toBe(`35°21'36.0" N`);
    // 秒の四捨五入で60秒に繰り上がるケース: 35 + 59/60 + 59.99/3600 -> 36°00'00.0" N
    const nearNextDeg = 35 + 59 / 60 + 59.99 / 3600;
    expect(formatCoordinate(nearNextDeg, true, 'dms')).toBe(`36°00'00.0" N`);
    expect(formatCoordPair(35.36, 138.75, 'dms', ', ')).toBe(`35°21'36.0" N, 138°45'00.0" E`);
  });

  it('方位角を0〜359°に正規化し8方位ラベルを付与すること', () => {
    expect(formatAzimuth(0)).toBe('0° (北)');
    expect(formatAzimuth(45)).toBe('45° (北東)');
    expect(formatAzimuth(90)).toBe('90° (東)');
    expect(formatAzimuth(180)).toBe('180° (南)');
    expect(formatAzimuth(-45)).toBe('315° (北西)');
    expect(formatAzimuth(359.7)).toBe('0° (北)');
  });
});
