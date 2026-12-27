import * as THREE from 'three';
import { BaseTileProvider } from '../../types';
import { TILE_PROVIDERS } from '../../config/mapSettings';

/** 取得失敗タイルの塗り色 */
const FALLBACK_COLOR = '#6b7280';
/** 個別タイル画像の最大LRUキャッシュ枚数 */
const MAX_IMAGE_CACHE_SIZE = 400;
/** 合成済みチャンクキャンバスの最大LRUキャッシュ枚数 */
const MAX_CANVAS_CACHE_SIZE = 160;
/** 同時実行する画像HTTPリクエストの上限数 */
const MAX_CONCURRENT_REQUESTS = 10;

const imageCache = new Map<string, HTMLImageElement>();
const inFlightImages = new Map<string, Promise<HTMLImageElement | null>>();
const canvasCache = new Map<string, HTMLCanvasElement>();

interface QueuedTask {
  run: () => void;
}
let activeRequests = 0;
const requestQueue: QueuedTask[] = [];

function pumpQueue(): void {
  while (activeRequests < MAX_CONCURRENT_REQUESTS && requestQueue.length > 0) {
    const next = requestQueue.shift()!;
    activeRequests++;
    next.run();
  }
}

function lruGet<T>(map: Map<string, T>, key: string): T | undefined {
  const val = map.get(key);
  if (val !== undefined) {
    map.delete(key);
    map.set(key, val);
  }
  return val;
}

function lruSet<T>(map: Map<string, T>, key: string, val: T, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, val);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/**
 * 3D地図テクスチャのメモリキャッシュをすべてクリアする。
 */
export function clearTileTextureCache(): void {
  imageCache.clear();
  canvasCache.clear();
}

/**
 * 3D地図テクスチャキャッシュの保持数を返す。
 */
export function getTileTextureCacheStats(): { imageCount: number; chunkCanvasCount: number } {
  return {
    imageCount: imageCache.size,
    chunkCanvasCount: canvasCache.size,
  };
}

function loadImageThrottled(url: string, isCancelled: () => boolean): Promise<HTMLImageElement | null> {
  const cached = lruGet(imageCache, url);
  if (cached) return Promise.resolve(cached);

  const pending = inFlightImages.get(url);
  if (pending) return pending;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    requestQueue.push({
      run: () => {
        // キュー待機中にキャンセルされた場合はネットワークアクセス自体をスキップする
        if (isCancelled()) {
          activeRequests--;
          inFlightImages.delete(url);
          pumpQueue();
          resolve(null);
          return;
        }

        const img = new Image();
        img.crossOrigin = 'anonymous';
        const finish = (result: HTMLImageElement | null) => {
          activeRequests--;
          inFlightImages.delete(url);
          if (result) {
            lruSet(imageCache, url, result, MAX_IMAGE_CACHE_SIZE);
          }
          pumpQueue();
          resolve(result);
        };
        img.onload = () => finish(img);
        img.onerror = () => finish(null);
        img.src = url;
      },
    });
    pumpQueue();
  });

  inFlightImages.set(url, promise);
  return promise;
}

function createTextureFromCanvas(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // タイル境界での隣接チャンクとの滲みを防ぐ
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * 地形チャンク（zoom/tx/ty）に貼り付ける地図テクスチャを生成する。
 * 近景の Z14 チャンクは 1 段細かい Z15 タイルを 2x2 合成し、解像度を確保する。
 * 遠景（Z10/Z12）は同ズームのタイル1枚を用い、リクエスト数を抑える。
 * LRUキャッシュと並列数制御により、再描画時の重複ダウンロードと接続飽和を防ぐ。
 */
export async function loadTileTexture(
  provider: BaseTileProvider,
  tx: number,
  ty: number,
  zoom: number,
  isCancelled: () => boolean = () => false,
): Promise<THREE.Texture | null> {
  if (isCancelled()) return null;

  const canvasKey = `${provider}/${zoom}/${tx}/${ty}`;
  const cachedCanvas = lruGet(canvasCache, canvasKey);
  if (cachedCanvas) {
    return createTextureFromCanvas(cachedCanvas);
  }

  const def = TILE_PROVIDERS[provider];
  const texZoom = Math.min(zoom >= 14 ? zoom + 1 : zoom, def.maxZoom);
  const sub = Math.pow(2, texZoom - zoom);
  const size = 256 * sub;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let allLoaded = true;
  const jobs: Promise<void>[] = [];
  for (let dy = 0; dy < sub; dy++) {
    for (let dx = 0; dx < sub; dx++) {
      const x = tx * sub + dx;
      const y = ty * sub + dy;
      const url = def.url.replace('{z}', String(texZoom)).replace('{x}', String(x)).replace('{y}', String(y));
      jobs.push(
        loadImageThrottled(url, isCancelled).then((img) => {
          if (img) {
            ctx.drawImage(img, dx * 256, dy * 256, 256, 256);
          } else {
            allLoaded = false;
            ctx.fillStyle = FALLBACK_COLOR;
            ctx.fillRect(dx * 256, dy * 256, 256, 256);
          }
        }),
      );
    }
  }
  await Promise.all(jobs);
  if (isCancelled()) return null;

  if (allLoaded) {
    lruSet(canvasCache, canvasKey, canvas, MAX_CANVAS_CACHE_SIZE);
  }

  return createTextureFromCanvas(canvas);
}
