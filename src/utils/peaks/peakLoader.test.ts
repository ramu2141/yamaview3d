import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getBuiltInNearbyPeaks,
  getBuiltInPeaksInBbox,
  mergeAndFilterPeaks,
  mergePeaksInBbox,
  fetchOsmPeaksAround,
} from './peakLoader';
import rawPeaksJson from '../../data/japanMajorPeaks.json';
import { filterAndSortMajorPeaks } from '../../data/japanMajorPeaks';

describe('peakLoader & japanMajorPeaks.json', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('外部JSONファイル (japanMajorPeaks.json) から主要山岳データが正しく読み込まれること', () => {
    expect(Array.isArray(rawPeaksJson)).toBe(true);
    expect(rawPeaksJson.length).toBeGreaterThanOrEqual(100);
    expect(rawPeaksJson.some((p) => p.name.includes('富士山'))).toBe(true);
  });

  it('指定範囲内の主要山岳を内蔵JSONデータから抽出すること', () => {
    const nearFuji = getBuiltInNearbyPeaks(35.3606, 138.7274, 25);
    const names = nearFuji.map((p) => p.name);
    expect(names).toContain('富士山 (剣ヶ峰)');
    expect(names).toContain('宝永山');
    expect(names).not.toContain('利尻山');
  });

  it('2D地図用のBBox抽出とOSMピーク重複排除が正しく動作すること', () => {
    const builtIn = getBuiltInPeaksInBbox(35.3, 138.6, 35.45, 138.85);
    const osm = [
      // 富士山剣ヶ峰とほぼ同座標（重複 -> 除外されるべき）
      { id: 'osm-1', name: '富士山', lat: 35.3607, lng: 138.7275, elevation: 3776 },
      // 小富士（内蔵にない近隣ピーク -> 追加されるべき）
      { id: 'osm-2', name: '小富士', lat: 35.3761, lng: 138.7867, elevation: 1979 },
    ];

    const merged2D = mergePeaksInBbox(builtIn, osm);
    expect(merged2D.some((p) => p.id === 'osm-1')).toBe(false);
    expect(merged2D.some((p) => p.name === '小富士')).toBe(true);

    const merged3D = mergeAndFilterPeaks(builtIn, osm, 35.3606, 138.7274, 15);
    expect(merged3D.some((p) => p.id === 'osm-1')).toBe(false);
    expect(merged3D.some((p) => p.name === '小富士')).toBe(true);
  });

  it('広域（最大50km）のOverpass BBox取得およびグリッドキャッシュが動作すること', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        elements: [
          {
            id: 99901,
            lat: 36.15,
            lon: 140.12,
            tags: { name: '宝篋山', ele: '461' },
          },
        ],
      }),
    } as Response);

    const res1 = await fetchOsmPeaksAround(36.2, 140.1, 35);
    expect(res1.some((p) => p.name === '宝篋山' && p.elevation === 461)).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 同一グリッドセル範囲の再取得ではキャッシュがヒットしネットワーク通信が発生しないこと
    const res2 = await fetchOsmPeaksAround(36.2, 140.1, 35);
    expect(res2.some((p) => p.name === '宝篋山')).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('ジャンプ画面用のJSON山岳データ絞り込み・並び替え（括弧揺れ吸収・標高順・主要峰フィルタ）が動作すること', () => {
    const byName = filterAndSortMajorPeaks('富士山剣ヶ峰', 'north', false);
    expect(byName.length).toBe(1);
    expect(byName[0].id).toBe('pk-fuji');

    const byElev = filterAndSortMajorPeaks('', 'elevation', false);
    expect(byElev[0].id).toBe('pk-fuji');
    expect(byElev[0].elevation).toBe(3776);
    expect(byElev[1].elevation).toBeLessThanOrEqual(byElev[0].elevation);

    const prominentTsukuba = filterAndSortMajorPeaks('筑波山', 'north', true);
    expect(prominentTsukuba.every((p) => p.prominent === true)).toBe(true);
    expect(prominentTsukuba.some((p) => p.name.includes('女体山'))).toBe(true);
    expect(prominentTsukuba.some((p) => p.name.includes('男体山'))).toBe(false);
  });
});
