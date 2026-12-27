import { describe, it, expect } from 'vitest';
import { createBackupZipArchive, parseBackupArchiveBytes } from './dataBackup';
import { extractZipTextEntries } from './zipArchive';
import { DEFAULT_APP_SETTINGS, DEFAULT_TERRAIN_3D_SETTINGS, normalizeBookmarkCategory } from '../../config/mapSettings';
import { BookmarkCategory } from '../../types';

describe('dataBackup (ZIP 分割格納: settings.json + bookmarks.json + routes/index.json + routes/*.csv)', () => {
  it('bookmarks.json 形式かつ routes/index.json に統計値を含めず出力し、復元時に距離・累積標高が再計算されること', async () => {
    const zipBytes = await createBackupZipArchive({
      bookmarks: [
        {
          id: 'bm-1',
          name: '富士山 "剣ヶ峰"',
          lat: 35.3606,
          lng: 138.7274,
          elevation: 3776,
          category: 'peak',
          note: 'カンマ, と\n改行を含むメモ',
          createdAt: '2026-12-27T00:00:00.000Z',
        },
        {
          id: 'bm-2',
          name: '吉田口五合目',
          lat: 35.3942,
          lng: 138.7328,
          elevation: 2305,
          category: '登山口' as unknown as BookmarkCategory,
          createdAt: '2026-12-27T00:00:00.000Z',
        },
      ],
      routes: [
        {
          id: 'rt-yoshida',
          name: '吉田ルート',
          color: '#10b981',
          visible: true,
          distance: 99999,
          elevationGain: 9999,
          elevationLoss: 9999,
          points: [
            { lat: 35.3942, lng: 138.7328, elevation: 2305 },
            { lat: 35.3755, lng: 138.7351 },
            { lat: 35.3606, lng: 138.7274, elevation: 3776.2 },
          ],
        },
      ],
      appSettings: { ...DEFAULT_APP_SETTINGS, theme: 'dark', unitSystem: 'metric' },
      terrain3DSettings: { ...DEFAULT_TERRAIN_3D_SETTINGS, fov: 45 },
      profileResolution: 40,
      tileProvider: 'gsi-pale',
      visual2D: {
        showHillshade: true,
        showElevationColor: true,
        elevationColorConfigId: 'default',
        elevationColorOpacity: 0.65,
        show2DPeakLabels: true,
      },
      camera3D: {
        cameraMode: 'ORBIT',
        elevationScale: 1.4,
      },
    });

    const entries = await extractZipTextEntries(zipBytes);
    expect(entries.has('settings.json')).toBe(true);
    expect(entries.has('bookmarks.json')).toBe(true);
    expect(entries.has('bookmarks.csv')).toBe(false);
    expect(entries.has('routes/index.json')).toBe(true);

    // routes/index.json に distance, elevationGain, elevationLoss が含まれないことを検証
    const routesIndexObj = JSON.parse(entries.get('routes/index.json')!);
    expect(routesIndexObj).toHaveLength(1);
    expect(Object.keys(routesIndexObj[0]).sort()).toEqual(
      ['color', 'file', 'id', 'name', 'visible'].sort()
    );
    expect('distance' in routesIndexObj[0]).toBe(false);
    expect('elevationGain' in routesIndexObj[0]).toBe(false);
    expect('elevationLoss' in routesIndexObj[0]).toBe(false);

    const routeCsvEntry = Array.from(entries.entries()).find(
      ([path]) => path.startsWith('routes/') && path.endsWith('.csv')
    );
    expect(routeCsvEntry).toBeDefined();
    expect(routeCsvEntry![1]).toContain('lat,lng,elevation');
    expect(routeCsvEntry![1]).toContain('35.3942,138.7328,2305');

    // 完全復元と英語カテゴリ正規化・統計値再計算の検証
    const bookmarksJsonObj = JSON.parse(entries.get('bookmarks.json')!);
    expect(bookmarksJsonObj[0].category).toBe('peak');
    expect(bookmarksJsonObj[1].category).toBe('trailhead');

    const restored = await parseBackupArchiveBytes(zipBytes);
    expect(restored.bookmarks).toHaveLength(2);
    expect(restored.bookmarks[0].name).toBe('富士山 "剣ヶ峰"');
    expect(restored.bookmarks[0].category).toBe('peak');
    expect(restored.bookmarks[0].note).toBe('カンマ, と\n改行を含むメモ');
    expect(restored.bookmarks[1].category).toBe('trailhead');

    expect(normalizeBookmarkCategory('山頂')).toBe('peak');
    expect(normalizeBookmarkCategory('登山口')).toBe('trailhead');
    expect(normalizeBookmarkCategory('山小屋')).toBe('hut');
    expect(normalizeBookmarkCategory('展望地')).toBe('viewpoint');
    expect(normalizeBookmarkCategory('その他')).toBe('other');

    expect(restored.routes).toHaveLength(1);
    expect(restored.routes[0].color).toBe('#10b981');
    expect(restored.routes[0].points).toHaveLength(3);
    expect(restored.routes[0].points[0].elevation).toBe(2305);
    expect(restored.routes[0].points[1].elevation).toBeUndefined();
    expect(restored.routes[0].points[2].elevation).toBe(3776.2);
    // 2305 -> 3776.2 の標高差 +1471.2m が座標列から正しく再計算されていること
    expect(restored.routes[0].distance).toBeGreaterThan(3000);
    expect(restored.routes[0].elevationGain).toBeCloseTo(1471.2, 1);
    expect(restored.routes[0].elevationLoss).toBe(0);
  });

  it('大量のルート座標（5,000点）でもDeflate圧縮により単一整形JSON比で大幅に軽量化されること', async () => {
    const densePoints = Array.from({ length: 5000 }, (_, i) => ({
      lat: 35.3 + i * 0.0001,
      lng: 138.7 + i * 0.0001,
      elevation: 1500 + (i % 500),
    }));

    const rawJsonSize = JSON.stringify(densePoints, null, 2).length;
    const zipBytes = await createBackupZipArchive({
      bookmarks: [],
      routes: [
        {
          id: 'rt-large',
          name: '長大縦走ルート',
          color: '#f43f5e',
          visible: true,
          distance: 80000,
          elevationGain: 4500,
          elevationLoss: 4500,
          points: densePoints,
        },
      ],
      appSettings: DEFAULT_APP_SETTINGS,
      terrain3DSettings: DEFAULT_TERRAIN_3D_SETTINGS,
      profileResolution: 50,
      tileProvider: 'gsi-std',
    });

    expect(zipBytes.byteLength).toBeLessThan(rawJsonSize * 0.2);

    const restored = await parseBackupArchiveBytes(zipBytes);
    expect(restored.routes[0].points).toHaveLength(5000);
  });
});
