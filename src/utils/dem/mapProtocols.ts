import maplibregl from 'maplibre-gl';
import { decodeRGBToElevation } from './demDecoder';
import { ElevationColorConfig, defaultElevationColorConfig, elevationColorConfigs } from '../../config/elevationColors';

// 標高から色を補間して計算する（2Dタイル生成と3D頂点カラーで共用）
export function getColorForElevation(elevation: number, config: ElevationColorConfig): [number, number, number] {
  const stops = config.stops;
  if (elevation <= stops[0].elevation) return stops[0].color;
  if (elevation >= stops[stops.length - 1].elevation) return stops[stops.length - 1].color;

  for (let i = 0; i < stops.length - 1; i++) {
    const s1 = stops[i];
    const s2 = stops[i + 1];
    if (elevation >= s1.elevation && elevation <= s2.elevation) {
      const ratio = (elevation - s1.elevation) / (s2.elevation - s1.elevation);
      const r = Math.round(s1.color[0] + (s2.color[0] - s1.color[0]) * ratio);
      const g = Math.round(s1.color[1] + (s2.color[1] - s1.color[1]) * ratio);
      const b = Math.round(s1.color[2] + (s2.color[2] - s1.color[2]) * ratio);
      return [r, g, b];
    }
  }
  return [0, 0, 0];
}

// 共通のタイル画像取得＆デコード関数
async function processTile(
  urlParams: { z: string; x: string; y: string },
  processPixel: (r: number, g: number, b: number) => [number, number, number, number]
): Promise<ArrayBuffer> {
  const url = `https://cyberjapandata.gsi.go.jp/xyz/dem_png/${urlParams.z}/${urlParams.x}/${urlParams.y}.png`;
  
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Failed to get canvas context'));

      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, 256, 256);
      const data = imageData.data;

      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b, a] = processPixel(data[i], data[i + 1], data[i + 2]);
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = a;
      }

      ctx.putImageData(imageData, 0, 0);
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error('Failed to create blob'));
        blob.arrayBuffer().then(resolve).catch(reject);
      }, 'image/png');
    };
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = url;
  });
}

// 国土地理院DEMのRGBをMapbox Terrain-RGB形式に変換
function convertToTerrainRGB(r: number, g: number, b: number): [number, number, number, number] {
  const elev = decodeRGBToElevation(r, g, b);
  if (elev === null) return [0, 0, 0, 0]; 

  const h = elev;
  const value = Math.max(0, Math.floor((h + 10000) * 10));
  
  const tr = Math.floor(value / 65536);
  const tg = Math.floor((value % 65536) / 256);
  const tb = Math.floor(value % 256);

  return [tr, tg, tb, 255];
}

function createElevationColorConverter(config: ElevationColorConfig) {
  return function convertToElevationColor(r: number, g: number, b: number): [number, number, number, number] {
    const elev = decodeRGBToElevation(r, g, b);
    if (elev === null) return [0, 0, 0, 0];

    const [cr, cg, cb] = getColorForElevation(elev, config);
    return [cr, cg, cb, 255];
  };
}

let protocolsRegistered = false;

export function registerCustomProtocols() {
  if (protocolsRegistered) return;
  protocolsRegistered = true;

  // gsi-terrain-rgb://{z}/{x}/{y}
  maplibregl.addProtocol('gsi-terrain-rgb', async (params) => {
    const match = params.url.match(/gsi-terrain-rgb:\/\/(.+)\/(.+)\/(.+)/);
    if (!match) throw new Error('Invalid URL format');
    
    try {
      const buffer = await processTile({ z: match[1], x: match[2], y: match[3] }, convertToTerrainRGB);
      return { data: buffer };
    } catch (e) {
      return { data: new ArrayBuffer(0) };
    }
  });

  // gsi-elevation-color://{configId}/{z}/{x}/{y}
  maplibregl.addProtocol('gsi-elevation-color', async (params) => {
    const match = params.url.match(/gsi-elevation-color:\/\/([^\/]+)\/(.+)\/(.+)\/(.+)/);
    if (!match) throw new Error('Invalid URL format');
    
    const configId = match[1];
    const config = elevationColorConfigs.find(c => c.id === configId) || defaultElevationColorConfig;

    try {
      const converter = createElevationColorConverter(config);
      const buffer = await processTile({ z: match[2], x: match[3], y: match[4] }, converter);
      return { data: buffer };
    } catch (e) {
      return { data: new ArrayBuffer(0) };
    }
  });
}
