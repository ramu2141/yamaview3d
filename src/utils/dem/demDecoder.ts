/**
 * 国土地理院 PNG 標高タイル (DEM) デコーダ
 * DEM5A (5mメッシュ / zoom 15) および DEM10B (10mメッシュ / zoom 14) に対応
 *
 * RGBデコード仕様:
 * x = R * 65536 + G * 256 + B
 * x < 2^23 : h = x * 0.01 (m)
 * x = 2^23 : データなし (null)
 * x > 2^23 : h = (x - 2^24) * 0.01 (m)
 */

interface TileCoord {
  tileX: number;
  tileY: number;
  pixelX: number;
  pixelY: number;
  zoom: number;
}

// 緯度・経度から指定ズームのタイル座標およびピクセル座標を算出
export function latLngToTileCoord(lat: number, lng: number, zoom: number): TileCoord {
  const n = Math.pow(2, zoom);
  const latRad = (lat * Math.PI) / 180;

  const exactX = ((lng + 180) / 360) * n;
  const exactY = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const tileX = Math.floor(exactX);
  const tileY = Math.floor(exactY);

  const pixelX = Math.floor((exactX - tileX) * 256);
  const pixelY = Math.floor((exactY - tileY) * 256);

  return { tileX, tileY, pixelX, pixelY, zoom };
}

// RGB値から標高 (m) を計算
export function decodeRGBToElevation(r: number, g: number, b: number): number | null {
  const x = r * 65536 + g * 256 + b;
  const INVALID_VAL = 8388608; // 2^23

  if (x === INVALID_VAL) {
    return null;
  }

  if (x < INVALID_VAL) {
    return x * 0.01;
  } else {
    return (x - 16777216) * 0.01; // 2^24
  }
}

// LRU キャッシュ付きタイル画像キャッシュ（最大エントリ数を制限しメモリ成長を防止）
let tileCacheMaxSize = 500;
const BYTES_PER_TILE_IMAGEDATA = 256 * 256 * 4;
const tileCache = new Map<string, ImageData | null>();
const pendingFetches = new Map<string, Promise<ImageData | null>>();

/**
 * DEMタイルメモリキャッシュの現在の統計情報を返す。
 */
export function getDemCacheStats(): { count: number; maxEntries: number; estimatedBytes: number } {
  let validTileCount = 0;
  for (const val of tileCache.values()) {
    if (val !== null) validTileCount++;
  }
  return {
    count: tileCache.size,
    maxEntries: tileCacheMaxSize,
    estimatedBytes: validTileCount * BYTES_PER_TILE_IMAGEDATA,
  };
}

/**
 * DEMタイルメモリキャッシュの最大保持枚数を変更し、超過分を古い順に破棄する。
 */
export function setDemCacheMaxSize(maxEntries: number): void {
  tileCacheMaxSize = Math.max(50, Math.floor(maxEntries));
  while (tileCache.size > tileCacheMaxSize) {
    const oldestKey = tileCache.keys().next().value;
    if (oldestKey === undefined) break;
    tileCache.delete(oldestKey);
  }
}

/**
 * DEMタイルメモリキャッシュをすべてクリアする。
 */
export function clearDemCache(): void {
  tileCache.clear();
}

/**
 * LRU方式でキャッシュにエントリを追加する。
 * Map は挿入順を保持するため、アクセス時に再挿入することで LRU 順を維持する。
 */
function tileCacheSet(key: string, value: ImageData | null): void {
  // 既存エントリがあれば削除して再挿入（LRU順の更新）
  if (tileCache.has(key)) {
    tileCache.delete(key);
  }
  tileCache.set(key, value);
  // 最大サイズ超過時に最も古いエントリを削除
  while (tileCache.size > tileCacheMaxSize) {
    const oldestKey = tileCache.keys().next().value;
    if (oldestKey !== undefined) {
      tileCache.delete(oldestKey);
    } else {
      break;
    }
  }
}

/**
 * LRU方式でキャッシュからエントリを取得する。
 * ヒット時に再挿入してアクセス順を更新する。
 */
function tileCacheGet(key: string): { hit: boolean; value: ImageData | null } {
  if (!tileCache.has(key)) {
    return { hit: false, value: null };
  }
  const value = tileCache.get(key)!;
  // LRU順更新: 削除して末尾に再挿入
  tileCache.delete(key);
  tileCache.set(key, value);
  return { hit: true, value };
}

/**
 * 国土地理院 DEM PNG タイル画像データを非同期取得
 */
export async function fetchTileImageData(
  tileX: number,
  tileY: number,
  zoom: number,
  tileType: 'dem5a_png' | 'dem_png' = 'dem_png'
): Promise<ImageData | null> {
  const cacheKey = `${tileType}/${zoom}/${tileX}/${tileY}`;

  const cached = tileCacheGet(cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  if (pendingFetches.has(cacheKey)) {
    return pendingFetches.get(cacheKey)!;
  }

  const promise = new Promise<ImageData | null>((resolve) => {
    const url = `https://cyberjapandata.gsi.go.jp/xyz/${tileType}/${zoom}/${tileX}/${tileY}.png`;
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          tileCacheSet(cacheKey, null);
          resolve(null);
          return;
        }

        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, 256, 256);
        tileCacheSet(cacheKey, imageData);
        resolve(imageData);
      } catch {
        tileCacheSet(cacheKey, null);
        resolve(null);
      }
    };

    img.onerror = () => {
      tileCacheSet(cacheKey, null);
      resolve(null);
    };

    img.src = url;
  }).finally(() => {
    pendingFetches.delete(cacheKey);
  });

  pendingFetches.set(cacheKey, promise);
  return promise;
}

/**
 * 緯度・経度に対応する標高 (m) を取得 (DEM5A -> DEM10B のフォールバック)
 */
export async function getElevationAt(lat: number, lng: number): Promise<number | null> {
  // 1. DEM5A (zoom 15: 高精度5mメッシュ) を試行
  const coord15 = latLngToTileCoord(lat, lng, 15);
  const data15 = await fetchTileImageData(coord15.tileX, coord15.tileY, 15, 'dem5a_png');

  if (data15) {
    const px = Math.min(255, Math.max(0, coord15.pixelX));
    const py = Math.min(255, Math.max(0, coord15.pixelY));
    const index = (py * 256 + px) * 4;
    const elev = decodeRGBToElevation(data15.data[index], data15.data[index + 1], data15.data[index + 2]);
    if (elev !== null) return elev;
  }

  // 2. DEM10B (zoom 14: 10mメッシュ) をフォールバック試行
  const coord14 = latLngToTileCoord(lat, lng, 14);
  const data14 = await fetchTileImageData(coord14.tileX, coord14.tileY, 14, 'dem_png');

  if (data14) {
    const px = Math.min(255, Math.max(0, coord14.pixelX));
    const py = Math.min(255, Math.max(0, coord14.pixelY));
    const index = (py * 256 + px) * 4;
    return decodeRGBToElevation(data14.data[index], data14.data[index + 1], data14.data[index + 2]);
  }

  return null;
}
