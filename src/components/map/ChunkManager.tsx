import React, { useEffect, useState, useRef, useCallback } from 'react';
import * as THREE from 'three';
import { generateTileChunk, TerrainChunkData } from '../../utils/dem/terrainMesh';
import { latLngToTileCoord } from '../../utils/dem/demDecoder';
import { getColorForElevation } from '../../utils/dem/mapProtocols';
import { loadTileTexture } from '../../utils/map/tileTexture';
import { ElevationColorConfig, elevationColorConfigs, defaultElevationColorConfig } from '../../config/elevationColors';
import { BaseTileProvider, Terrain3DSurface } from '../../types';

/** ワールド座標(x, z)における地表のワールドY座標（elevationScale 適用済み）を返す。未ロード領域は null */
export type HeightSampler = (x: number, z: number) => number | null;

interface ChunkManagerProps {
  /** LOD 選択の基準となる注視点（この付近が最高解像度になる） */
  cameraLat: number;
  cameraLng: number;
  /** ワールド座標原点 */
  centerLat: number;
  centerLng: number;
  elevationScale?: number;
  /** 地表高さサンプラを親へ公開するための ref */
  heightSamplerRef?: React.MutableRefObject<HeightSampler | null>;
  /** 地形表面の描画方式 */
  surface?: Terrain3DSurface;
  solidColor?: string;
  wireframe?: boolean;
  /** surface === 'elevation-color' 時に用いる色分けプロファイル */
  elevationColorConfigId?: string;
  /** チャンク集合が更新された際に親へ通知するコールバック */
  onChunksChange?: () => void;
}

const SEGMENTS = 256;

const LUT_MIN_ELEV = -500;
const LUT_MAX_ELEV = 4500;
const lutCache = new Map<string, Float32Array>();

/**
 * 標高(1m刻み) → リニアRGB のルックアップテーブルを取得する。
 * 設定ファイルの色は sRGB のため、頂点カラー用にリニア空間へ変換して保持する。
 */
function getColorLUT(config: ElevationColorConfig): Float32Array {
  const cached = lutCache.get(config.id);
  if (cached) return cached;
  const n = LUT_MAX_ELEV - LUT_MIN_ELEV + 1;
  const lut = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const [r, g, b] = getColorForElevation(LUT_MIN_ELEV + i, config);
    c.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    lut[i * 3] = c.r;
    lut[i * 3 + 1] = c.g;
    lut[i * 3 + 2] = c.b;
  }
  lutCache.set(config.id, lut);
  return lut;
}

function buildVertexColors(positions: Float32Array, config: ElevationColorConfig): Float32Array {
  const lut = getColorLUT(config);
  const count = positions.length / 3;
  const colors = new Float32Array(count * 3);
  const maxIdx = LUT_MAX_ELEV - LUT_MIN_ELEV;
  for (let i = 0; i < count; i++) {
    const elev = positions[i * 3 + 1];
    const idx = Math.max(0, Math.min(maxIdx, Math.round(elev) - LUT_MIN_ELEV)) * 3;
    colors[i * 3] = lut[idx];
    colors[i * 3 + 1] = lut[idx + 1];
    colors[i * 3 + 2] = lut[idx + 2];
  }
  return colors;
}

const isTileSurface = (s: Terrain3DSurface): s is BaseTileProvider =>
  s !== 'elevation-color' && s !== 'solid';

interface TerrainChunkProps {
  data: TerrainChunkData;
  scale: number;
  surface: Terrain3DSurface;
  solidColor: string;
  wireframe: boolean;
  colorConfig: ElevationColorConfig;
}

const TerrainChunk: React.FC<TerrainChunkProps> = ({ data, scale, surface, solidColor, wireframe, colorConfig }) => {
  const geometryRef = useRef<THREE.BufferGeometry>(null);
  const materialRef = useRef<THREE.MeshStandardMaterial>(null);
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const [, setColorVersion] = useState(0);

  useEffect(() => {
    if (geometryRef.current && data) {
      const geometry = geometryRef.current;
      
      // elevationScale を Y 座標に適用
      const numPositions = data.positions.length;
      const scaledPositions = new Float32Array(numPositions);
      for (let i = 0; i < numPositions; i += 3) {
        scaledPositions[i] = data.positions[i];
        scaledPositions[i + 1] = data.positions[i + 1] * scale;
        scaledPositions[i + 2] = data.positions[i + 2];
      }
      
      geometry.setAttribute('position', new THREE.BufferAttribute(scaledPositions, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
      geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    }

    // アンマウント時に GPU メモリを解放する
    return () => {
      if (geometryRef.current) {
        geometryRef.current.dispose();
      }
    };
  }, [data, scale]);

  // 標高色分け: 生標高（強調倍率適用前）から頂点カラーを生成する
  useEffect(() => {
    const geometry = geometryRef.current;
    if (!geometry || surface !== 'elevation-color') return;
    geometry.setAttribute('color', new THREE.BufferAttribute(buildVertexColors(data.positions, colorConfig), 3));
    setColorVersion(v => v + 1);
  }, [data, surface, colorConfig]);

  // 地図テクスチャ: チャンクと同じタイル範囲の画像を非同期ロードする
  useEffect(() => {
    if (!isTileSurface(surface)) {
      setTexture(null);
      return;
    }
    const [zoomStr, txStr, tyStr] = data.id.split('_');
    let cancelled = false;
    let loaded: THREE.Texture | null = null;
    loadTileTexture(surface, parseInt(txStr, 10), parseInt(tyStr, 10), parseInt(zoomStr, 10), () => cancelled)
      .then(tex => {
        if (cancelled) {
          tex?.dispose();
          return;
        }
        loaded = tex;
        setTexture(tex);
      });
    return () => {
      cancelled = true;
      loaded?.dispose();
    };
  }, [data.id, surface]);

  const useVertexColors = surface === 'elevation-color';
  const activeMap = isTileSurface(surface) ? texture : null;
  // テクスチャ未ロードの間は中間色で代替表示する
  const baseColor = surface === 'solid' ? solidColor : (useVertexColors || activeMap ? '#ffffff' : '#9ca3af');

  // map / vertexColors の有無が変わるとシェーダー再コンパイルが必要
  useEffect(() => {
    if (materialRef.current) materialRef.current.needsUpdate = true;
  }, [useVertexColors, activeMap]);

  // LOD間のタイル重複は選択段階で完全に排除しているため、通常の深度テストのみで
  // 正しい前後関係が得られる（ステンシルは画面空間マスクで奥行きを無視するため使用しない）。
  return (
    <mesh position={[data.offsetX, 0, data.offsetZ]}>
      <bufferGeometry ref={geometryRef} />
      <meshStandardMaterial 
        ref={materialRef}
        color={baseColor}
        map={activeMap}
        vertexColors={useVertexColors}
        wireframe={wireframe} 
        roughness={0.95} 
        metalness={0.0}
      />
    </mesh>
  );
};

/**
 * 指定ズームの親タイル境界に整列した 2x2 親タイルブロックを求める。
 * カメラ位置に最も近い親タイル角を中心とするため、カメラはブロック境界から
 * 常に親タイル0.5枚分以上内側に位置する。
 * 戻り値は親ズームでのタイル範囲 [minX, minY]（2x2なので max は +1）。
 */
function alignedParentBlock(lat: number, lng: number, parentZoom: number): { minX: number; minY: number } {
  const c = latLngToTileCoord(lat, lng, parentZoom);
  // タイル内ピクセル位置から最寄りの角を決定する
  const cornerX = c.tileX + (c.pixelX >= 128 ? 1 : 0);
  const cornerY = c.tileY + (c.pixelY >= 128 ? 1 : 0);
  return { minX: cornerX - 1, minY: cornerY - 1 };
}

/** 親ブロック(2x2, parentZoom)に含まれる childZoom のタイル座標を列挙する */
function expandBlock(block: { minX: number; minY: number }, parentZoom: number, childZoom: number): Set<string> {
  const s = Math.pow(2, childZoom - parentZoom);
  const out = new Set<string>();
  for (let y = block.minY * s; y < (block.minY + 2) * s; y++) {
    for (let x = block.minX * s; x < (block.minX + 2) * s; x++) {
      out.add(`${childZoom}_${x}_${y}`);
    }
  }
  return out;
}

/**
 * 注視点を基準に、LOD間で重複も隙間もない必要タイルID集合を求める（四分木整列方式）。
 * 各LOD領域を1段下のLODのタイル境界に揃える。
 */
function computeRequiredTiles(lat: number, lng: number): Set<string> {
  // Z14: Z12境界に整列した 2x2 Z12 ブロック = 8x8 Z14 タイル
  const z12BlockForZ14 = alignedParentBlock(lat, lng, 12);
  const z14TileSet = expandBlock(z12BlockForZ14, 12, 14);

  // Z12: Z10境界に整列した 2x2 Z10 ブロック = 8x8 Z12 タイル（Z14領域を除く）
  const z10BlockForZ12 = alignedParentBlock(lat, lng, 10);
  const z12Excluded = expandBlock(z12BlockForZ14, 12, 12);
  const result = new Set<string>(z14TileSet);
  for (const key of expandBlock(z10BlockForZ12, 10, 12)) {
    if (!z12Excluded.has(key)) result.add(key);
  }

  // Z10: 注視点周辺 7x7（Z12領域の 2x2 Z10 ブロックを除く）
  const z10Excluded = expandBlock(z10BlockForZ12, 10, 10);
  const z10Coord = latLngToTileCoord(lat, lng, 10);
  const Z10_RADIUS = 3;
  for (let dx = -Z10_RADIUS; dx <= Z10_RADIUS; dx++) {
    for (let dy = -Z10_RADIUS; dy <= Z10_RADIUS; dy++) {
      const key = `10_${z10Coord.tileX + dx}_${z10Coord.tileY + dy}`;
      if (!z10Excluded.has(key)) result.add(key);
    }
  }
  return result;
}

/**
 * チャンク上の (x, z) における生標高を、terrainMesh.ts の三角形分割
 * (a-c-b: fx + fy <= 1, b-c-d: fx + fy > 1) と完全一致する重心座標補間で求める。
 * 範囲外なら null。
 */
function sampleChunk(chunk: TerrainChunkData, x: number, z: number): number | null {
  const left = chunk.offsetX - chunk.sizeX / 2;
  const top = chunk.offsetZ - chunk.sizeZ / 2;
  const u = ((x - left) / chunk.sizeX) * SEGMENTS;
  const v = ((z - top) / chunk.sizeZ) * SEGMENTS;
  if (u < 0 || v < 0 || u > SEGMENTS || v > SEGMENTS) return null;

  const ix = Math.min(Math.floor(u), SEGMENTS - 1);
  const iy = Math.min(Math.floor(v), SEGMENTS - 1);
  const fx = u - ix;
  const fy = v - iy;
  const row = SEGMENTS + 1;
  const p = chunk.positions;
  const h00 = p[(iy * row + ix) * 3 + 1];
  const h10 = p[(iy * row + ix + 1) * 3 + 1];
  const h01 = p[((iy + 1) * row + ix) * 3 + 1];
  const h11 = p[((iy + 1) * row + ix + 1) * 3 + 1];

  if (fx + fy <= 1) {
    return h00 + fx * (h10 - h00) + fy * (h01 - h00);
  }
  return h11 + (1 - fx) * (h01 - h11) + (1 - fy) * (h10 - h11);
}

export const ChunkManager: React.FC<ChunkManagerProps> = ({ 
  cameraLat, 
  cameraLng, 
  centerLat, 
  centerLng, 
  elevationScale = 1.0,
  heightSamplerRef,
  surface = 'gsi-photo',
  solidColor = '#8fa37a',
  wireframe = false,
  elevationColorConfigId = 'default',
  onChunksChange,
}) => {
  const colorConfig = elevationColorConfigs.find(c => c.id === elevationColorConfigId) || defaultElevationColorConfig;
  const [chunks, setChunks] = useState<Map<string, TerrainChunkData>>(new Map());
  const chunksRef = useRef<Map<string, TerrainChunkData>>(chunks);
  /** 最新の必要タイル集合。非同期ロード完了時はこれを基準に採否を決める */
  const requiredRef = useRef<Set<string>>(new Set());
  /** ロード中タイルID（重複リクエスト防止） */
  const inFlightRef = useRef<Set<string>>(new Set());
  /** ワールド原点。原点が変わった後に届いた旧原点基準のメッシュを破棄するために使う */
  const originKey = `${centerLat}_${centerLng}`;
  const originRef = useRef(originKey);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 地表高さサンプラを公開する（ズーム別バウンディングボックス＋直前ヒットチャンクの空間コヒーレンスで高速化）
  const samplerIndexRef = useRef<{
    z14: TerrainChunkData[];
    z12: TerrainChunkData[];
    z10: TerrainChunkData[];
    z14Bounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
    z12Bounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  }>({ z14: [], z12: [], z10: [], z14Bounds: null, z12Bounds: null });

  useEffect(() => {
    const z14: TerrainChunkData[] = [];
    const z12: TerrainChunkData[] = [];
    const z10: TerrainChunkData[] = [];

    const computeBounds = (list: TerrainChunkData[]) => {
      if (list.length === 0) return null;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const c of list) {
        const l = c.offsetX - c.sizeX / 2;
        const r = c.offsetX + c.sizeX / 2;
        const t = c.offsetZ - c.sizeZ / 2;
        const b = c.offsetZ + c.sizeZ / 2;
        if (l < minX) minX = l;
        if (r > maxX) maxX = r;
        if (t < minZ) minZ = t;
        if (b > maxZ) maxZ = b;
      }
      return { minX, maxX, minZ, maxZ };
    };

    for (const chunk of chunks.values()) {
      const zoom = parseInt(chunk.id, 10);
      if (zoom >= 14) z14.push(chunk);
      else if (zoom >= 12) z12.push(chunk);
      else z10.push(chunk);
    }

    samplerIndexRef.current = {
      z14,
      z12,
      z10,
      z14Bounds: computeBounds(z14),
      z12Bounds: computeBounds(z12),
    };
  }, [chunks]);

  useEffect(() => {
    if (!heightSamplerRef) return;
    let lastZ14: TerrainChunkData | null = null;
    let lastZ12: TerrainChunkData | null = null;
    let lastZ10: TerrainChunkData | null = null;

    heightSamplerRef.current = (x: number, z: number) => {
      const idx = samplerIndexRef.current;

      if (
        idx.z14Bounds &&
        x >= idx.z14Bounds.minX &&
        x <= idx.z14Bounds.maxX &&
        z >= idx.z14Bounds.minZ &&
        z <= idx.z14Bounds.maxZ
      ) {
        if (lastZ14) {
          const h = sampleChunk(lastZ14, x, z);
          if (h !== null) return h * elevationScale;
        }
        for (let i = 0; i < idx.z14.length; i++) {
          const c = idx.z14[i];
          if (c === lastZ14) continue;
          const h = sampleChunk(c, x, z);
          if (h !== null) {
            lastZ14 = c;
            return h * elevationScale;
          }
        }
      }

      if (
        idx.z12Bounds &&
        x >= idx.z12Bounds.minX &&
        x <= idx.z12Bounds.maxX &&
        z >= idx.z12Bounds.minZ &&
        z <= idx.z12Bounds.maxZ
      ) {
        if (lastZ12) {
          const h = sampleChunk(lastZ12, x, z);
          if (h !== null) return h * elevationScale;
        }
        for (let i = 0; i < idx.z12.length; i++) {
          const c = idx.z12[i];
          if (c === lastZ12) continue;
          const h = sampleChunk(c, x, z);
          if (h !== null) {
            lastZ12 = c;
            return h * elevationScale;
          }
        }
      }

      if (lastZ10) {
        const h = sampleChunk(lastZ10, x, z);
        if (h !== null) return h * elevationScale;
      }
      for (let i = 0; i < idx.z10.length; i++) {
        const c = idx.z10[i];
        if (c === lastZ10) continue;
        const h = sampleChunk(c, x, z);
        if (h !== null) {
          lastZ10 = c;
          return h * elevationScale;
        }
      }

      return null;
    };
    return () => {
      heightSamplerRef.current = null;
    };
  }, [heightSamplerRef, elevationScale]);

  // 原点変更（ジャンプ）時は全チャンクを破棄する（座標系が変わるため）
  useEffect(() => {
    if (originRef.current === originKey) return;
    originRef.current = originKey;
    inFlightRef.current.clear();
    const empty = new Map<string, TerrainChunkData>();
    chunksRef.current = empty;
    setChunks(empty);
  }, [originKey]);

  /** 必要集合に含まれないチャンクを削除する。ロード中は穴を避けるため旧チャンクを残す */
  const pruneStale = useCallback(() => {
    if (inFlightRef.current.size > 0) return;
    setChunks(prev => {
      const req = requiredRef.current;
      let changed = false;
      const next = new Map(prev);
      for (const key of next.keys()) {
        if (!req.has(key)) {
          next.delete(key);
          changed = true;
        }
      }
      if (!changed) return prev;
      chunksRef.current = next;
      return next;
    });
  }, []);

  const loadChunks = useCallback(async (
    camLat: number, camLng: number,
    cLat: number, cLng: number
  ) => {
    const required = computeRequiredTiles(camLat, camLng);
    requiredRef.current = required;
    const origin = `${cLat}_${cLng}`;

    const toLoad: { tx: number; ty: number; zoom: number; id: string }[] = [];
    for (const id of required) {
      if (chunksRef.current.has(id) || inFlightRef.current.has(id)) continue;
      const [zoomStr, txStr, tyStr] = id.split('_');
      toLoad.push({ zoom: parseInt(zoomStr, 10), tx: parseInt(txStr, 10), ty: parseInt(tyStr, 10), id });
    }

    if (toLoad.length === 0) {
      pruneStale();
      return;
    }

    for (const t of toLoad) inFlightRef.current.add(t.id);

    // 各タイルを個別に反映する（全件完了を待たず、届いたものから表示する）
    await Promise.all(toLoad.map(async ({ tx, ty, zoom, id }) => {
      let res: TerrainChunkData | null = null;
      try {
        res = await generateTileChunk(tx, ty, zoom, cLat, cLng);
      } catch (e) {
        console.error('Failed to load chunk', id, e);
      }
      if (originRef.current !== origin) return; // 原点変更後に届いた結果は破棄
      inFlightRef.current.delete(id);
      if (res && requiredRef.current.has(id)) {
        const chunk = res;
        setChunks(prev => {
          const next = new Map(prev);
          next.set(chunk.id, chunk);
          chunksRef.current = next;
          return next;
        });
        if (onChunksChange) onChunksChange();
      }
    }));

    if (originRef.current === origin) pruneStale();
  }, [pruneStale]);

  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      loadChunks(cameraLat, cameraLng, centerLat, centerLng);
    }, 50);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [cameraLat, cameraLng, centerLat, centerLng, loadChunks]);

  return (
    <>
      {Array.from(chunks.values()).map(chunk => (
        <TerrainChunk
          key={chunk.id}
          data={chunk}
          scale={elevationScale}
          surface={surface}
          solidColor={solidColor}
          wireframe={wireframe}
          colorConfig={colorConfig}
        />
      ))}
    </>
  );
};
