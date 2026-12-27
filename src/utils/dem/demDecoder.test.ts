import { describe, it, expect } from 'vitest';
import {
  decodeRGBToElevation,
  latLngToTileCoord,
  getDemCacheStats,
  setDemCacheMaxSize,
  clearDemCache,
} from './demDecoder';

describe('decodeRGBToElevation', () => {
  it('0, 0, 0 を 0m にデコードすること', () => {
    expect(decodeRGBToElevation(0, 0, 0)).toBe(0);
  });

  it('富士山 3776m (標高値 377600 = 0x05C300 -> R:5, G:195, B:0) を正しくデコードすること', () => {
    // 3776m -> 377600cm -> 5 * 65536 + 195 * 256 + 0
    const elev = decodeRGBToElevation(5, 195, 0);
    expect(elev).toBeCloseTo(3776.0, 1);
  });

  it('無効値 (2^23 = R:128, G:0, B:0) の場合に null を返すこと', () => {
    expect(decodeRGBToElevation(128, 0, 0)).toBeNull();
  });
});

describe('latLngToTileCoord', () => {
  it('富士山の緯度経度からズーム14のタイル座標を算出すること', () => {
    const coord = latLngToTileCoord(35.3606, 138.7274, 14);
    expect(coord.zoom).toBe(14);
    expect(coord.tileX).toBeGreaterThan(0);
    expect(coord.tileY).toBeGreaterThan(0);
    expect(coord.pixelX).toBeGreaterThanOrEqual(0);
    expect(coord.pixelX).toBeLessThan(256);
  });
});

describe('DEM cache management', () => {
  it('キャッシュ上限変更とクリアが正しく反映されること', () => {
    setDemCacheMaxSize(1000);
    expect(getDemCacheStats().maxEntries).toBe(1000);
    clearDemCache();
    expect(getDemCacheStats().count).toBe(0);
    setDemCacheMaxSize(500);
  });
});
