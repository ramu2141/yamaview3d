import { describe, it, expect } from 'vitest';
import { parseGPX, createTrackRoute, exportToGPX, computeRouteBounds } from './gpxParser';

describe('parseGPX', () => {
  it('正常な GPX XML からルート情報を正確にパースすること', () => {
    const sampleGPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="YamaView3D Test">
  <trk>
    <name>テスト登山ルート</name>
    <trkseg>
      <trkpt lat="35.3606" lon="138.7274">
        <ele>3776</ele>
      </trkpt>
      <trkpt lat="35.3620" lon="138.7290">
        <ele>3700</ele>
      </trkpt>
    </trkseg>
  </trk>
</gpx>`;

    const route = parseGPX(sampleGPX);
    expect(route).not.toBeNull();
    expect(route?.name).toBe('テスト登山ルート');
    expect(route?.points.length).toBe(2);
    expect(route?.points[0].elevation).toBe(3776);
    expect(route?.elevationLoss).toBeCloseTo(76, 1);
  });

  it('不正な GPX 文字列の場合に null を返すこと', () => {
    expect(parseGPX('invalid xml content')).toBeNull();
  });
});

describe('createTrackRoute', () => {
  it('ポイント配列から累積標高と総距離を正しく計算すること', () => {
    const pts = [
      { lat: 35.0, lng: 138.0, elevation: 100 },
      { lat: 35.01, lng: 138.0, elevation: 200 },
      { lat: 35.02, lng: 138.0, elevation: 150 },
    ];

    const route = createTrackRoute('手動作成ルート', pts, '#10b981');
    expect(route.name).toBe('手動作成ルート');
    expect(route.color).toBe('#10b981');
    expect(route.elevationGain).toBe(100);
    expect(route.elevationLoss).toBe(50);
    expect(route.distance).toBeGreaterThan(2000);
  });
});

describe('exportToGPX', () => {
  it('TrackRoute を GPX 1.1 XML に書き出し、parseGPX でラウンドトリップできること', () => {
    const original = createTrackRoute(
      '槍・穂高縦走 <Day 1 & 2>',
      [
        { lat: 36.342, lng: 137.6476, elevation: 3180 },
        { lat: 36.2892, lng: 137.648, elevation: 3190 },
      ],
      '#f43f5e'
    );

    const xml = exportToGPX(original);
    expect(xml).toContain('version="1.1"');
    expect(xml).toContain('&lt;Day 1 &amp; 2&gt;');

    const reparsed = parseGPX(xml);
    expect(reparsed).not.toBeNull();
    expect(reparsed?.name).toBe('槍・穂高縦走 <Day 1 & 2>');
    expect(reparsed?.points.length).toBe(2);
    expect(reparsed?.points[0].elevation).toBeCloseTo(3180, 1);
    expect(reparsed?.points[1].elevation).toBeCloseTo(3190, 1);
  });
});

describe('computeRouteBounds', () => {
  it('ポイント配列の最小・最大範囲と中心座標を算出すること', () => {
    const bounds = computeRouteBounds([
      { lat: 36.2, lng: 140.08 },
      { lat: 36.24, lng: 140.12 },
    ]);
    expect(bounds).not.toBeNull();
    expect(bounds?.minLat).toBe(36.2);
    expect(bounds?.maxLat).toBe(36.24);
    expect(bounds?.centerLat).toBeCloseTo(36.22, 5);
    expect(bounds?.centerLng).toBeCloseTo(140.1, 5);
    expect(computeRouteBounds([])).toBeNull();
  });
});
