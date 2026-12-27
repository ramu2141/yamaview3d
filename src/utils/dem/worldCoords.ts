import { latLngToTileCoord } from './demDecoder';

/**
 * 3D ワールド座標（メートル, 原点=中心座標）と緯度経度の相互変換。
 * terrainMesh.ts の generateTileChunk と同一の定義（Z14 ピクセル基準・中心緯度でのメートル換算）を用いるため、
 * ここで得た座標はタイルメッシュの頂点座標と一致する。
 */
const Z_BASE = 14;
const EARTH_CIRCUMFERENCE = 40075016.686;
const WORLD_PIXELS = 256 * Math.pow(2, Z_BASE);

export interface WorldProjection {
  worldToLatLng(x: number, z: number): { lat: number; lng: number };
  latLngToWorld(lat: number, lng: number): { x: number; z: number };
}

export function createWorldProjection(centerLat: number, centerLng: number): WorldProjection {
  const c = latLngToTileCoord(centerLat, centerLng, Z_BASE);
  const centerPx = c.tileX * 256 + c.pixelX;
  const centerPy = c.tileY * 256 + c.pixelY;
  const mPerPixel = (EARTH_CIRCUMFERENCE * Math.cos((centerLat * Math.PI) / 180)) / WORLD_PIXELS;

  return {
    worldToLatLng(x: number, z: number) {
      const px = centerPx + x / mPerPixel;
      const py = centerPy + z / mPerPixel;
      const lng = (px / WORLD_PIXELS) * 360 - 180;
      const n = Math.PI - (2 * Math.PI * py) / WORLD_PIXELS;
      const lat = (Math.atan(Math.sinh(n)) * 180) / Math.PI;
      return { lat, lng };
    },
    latLngToWorld(lat: number, lng: number) {
      const latRad = (lat * Math.PI) / 180;
      const px = ((lng + 180) / 360) * WORLD_PIXELS;
      const py = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * WORLD_PIXELS;
      return { x: (px - centerPx) * mPerPixel, z: (py - centerPy) * mPerPixel };
    },
  };
}
