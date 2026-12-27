import { latLngToTileCoord, fetchTileImageData, decodeRGBToElevation } from './demDecoder';

export interface TerrainData {
  elevations: Float32Array; // Z values
  width: number;
  height: number;
  minElevation: number;
  maxElevation: number;
}

/**
 * 中心座標から指定したグリッドサイズ（ピクセル数）分の標高データを結合して取得する。
 * Zoom 14のDEM10Bを使用（約10mメッシュ）。
 */
export async function generateTerrainData(
  centerLat: number,
  centerLng: number,
  zoom: number = 14,
  gridSize: number = 256 // 256x256 メッシュ
): Promise<TerrainData | null> {
  const centerCoord = latLngToTileCoord(centerLat, centerLng, zoom);
  
  const halfGrid = Math.floor(gridSize / 2);
  const startPixelX_Global = (centerCoord.tileX * 256) + centerCoord.pixelX - halfGrid;
  const startPixelY_Global = (centerCoord.tileY * 256) + centerCoord.pixelY - halfGrid;
  
  const elevations = new Float32Array(gridSize * gridSize);
  let minElevation = Infinity;
  let maxElevation = -Infinity;
  
  const minTileX = Math.floor(startPixelX_Global / 256);
  const maxTileX = Math.floor((startPixelX_Global + gridSize - 1) / 256);
  const minTileY = Math.floor(startPixelY_Global / 256);
  const maxTileY = Math.floor((startPixelY_Global + gridSize - 1) / 256);
  
  const tilePromises = [];
  for (let ty = minTileY; ty <= maxTileY; ty++) {
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      tilePromises.push(
        fetchTileImageData(tx, ty, zoom, 'dem_png').then(data => ({ tx, ty, data }))
      );
    }
  }
  
  const tileResults = await Promise.all(tilePromises);
  const tileMap = new Map<string, ImageData>();
  tileResults.forEach(res => {
    if (res.data) {
      tileMap.set(`${res.tx}_${res.ty}`, res.data);
    }
  });

  for (let y = 0; y < gridSize; y++) {
    const globalY = startPixelY_Global + y;
    const ty = Math.floor(globalY / 256);
    const py = globalY % 256;
    
    for (let x = 0; x < gridSize; x++) {
      const globalX = startPixelX_Global + x;
      const tx = Math.floor(globalX / 256);
      const px = globalX % 256;
      
      const imgData = tileMap.get(`${tx}_${ty}`);
      let elev = 0;
      if (imgData) {
        const index = (py * 256 + px) * 4;
        const decoded = decodeRGBToElevation(imgData.data[index], imgData.data[index+1], imgData.data[index+2]);
        elev = decoded !== null ? decoded : 0;
      }
      
      elevations[y * gridSize + x] = elev;
      if (elev < minElevation) minElevation = elev;
      if (elev > maxElevation) maxElevation = elev;
    }
  }
  
  return {
    elevations,
    width: gridSize,
    height: gridSize,
    minElevation: minElevation === Infinity ? 0 : minElevation,
    maxElevation: maxElevation === -Infinity ? 0 : maxElevation,
  };
}

export interface TerrainChunkData {
  id: string;
  positions: Float32Array;
  /** テクスチャ座標。タイル左上=(0,1)、右下=(1,0)（Texture.flipY=true 前提） */
  uvs: Float32Array;
  indices: Uint32Array;
  offsetX: number;
  offsetZ: number;
  sizeX: number;
  sizeZ: number;
  minElevation: number;
  maxElevation: number;
}

export async function generateTileChunk(
  tx: number,
  ty: number,
  zoom: number,
  centerLat: number,
  centerLng: number
): Promise<TerrainChunkData | null> {
  const z_base = 14;
  const C = 40075016.686; // 赤道周長(m)
  
  // 中心座標の基準ピクセル(z_base)
  const centerCoord = latLngToTileCoord(centerLat, centerLng, z_base);
  const centerPixelX_base = centerCoord.tileX * 256 + centerCoord.pixelX;
  const centerPixelY_base = centerCoord.tileY * 256 + centerCoord.pixelY;

  // タイル左上の基準ピクセル(z_base換算)
  const scale = Math.pow(2, z_base - zoom);
  const tilePixelX_base = tx * 256 * scale;
  const tilePixelY_base = ty * 256 * scale;

  // 中心からのオフセットピクセル
  const offsetX_px = tilePixelX_base - centerPixelX_base;
  const offsetY_px = tilePixelY_base - centerPixelY_base;

  // ピクセル→メートル変換係数 (中心緯度基準)
  const mPerPixel_base = (C * Math.cos(centerLat * Math.PI / 180)) / (256 * Math.pow(2, z_base));

  // オフセットとサイズ(メートル)
  const sizeX = 256 * scale * mPerPixel_base;
  const sizeZ = 256 * scale * mPerPixel_base;
  
  const offsetX = offsetX_px * mPerPixel_base + sizeX / 2;
  const offsetZ = offsetY_px * mPerPixel_base + sizeZ / 2;

  const id = `${zoom}_${tx}_${ty}`;
  
  // 自タイルと隣接タイル（右、下、右下）のDEMデータを並列取得
  // 境界頂点(x=256, y=256)で隣接タイルの標高を参照し、タイル間の標高を一致させる
  const [imgData, imgDataRight, imgDataBottom, imgDataBottomRight] = await Promise.all([
    fetchTileImageData(tx, ty, zoom, 'dem_png'),
    fetchTileImageData(tx + 1, ty, zoom, 'dem_png'),
    fetchTileImageData(tx, ty + 1, zoom, 'dem_png'),
    fetchTileImageData(tx + 1, ty + 1, zoom, 'dem_png'),
  ]);

  // 自タイルのDEMデータが取得できない場合はメッシュを生成しない。
  // 標高0のフラットタイルが山岳地帯で描画されるのを防止する。
  if (!imgData) {
    return null;
  }
  
  const SEGMENTS = 256;
  const numVertices = (SEGMENTS + 1) * (SEGMENTS + 1);
  const numSkirtVertices = SEGMENTS * 4 * 4; // 各セグメントごとに top1, top2, bottom1, bottom2 の4頂点を追加
  const totalVertices = numVertices + numSkirtVertices;
  
  const positions = new Float32Array(totalVertices * 3);
  const uvs = new Float32Array(totalVertices * 2);
  const indices: number[] = [];

  const dx = sizeX / SEGMENTS;
  const dz = sizeZ / SEGMENTS;
  const startX = -sizeX / 2;
  const startZ = -sizeZ / 2;

  let minElevation = Infinity;
  let maxElevation = -Infinity;

  // 指定グリッド位置(x, y)の標高を取得する。
  // 境界(x=256, y=256)は隣接タイルのピクセル0を参照して標高を一致させる。
  const getElevation = (x: number, y: number): number => {
    let tileData: ImageData | null = null;
    let px: number;
    let py: number;

    if (x < 256 && y < 256) {
      // タイル内部: 自タイル
      tileData = imgData;
      px = x;
      py = y;
    } else if (x === 256 && y < 256) {
      // 右端: 右隣接タイルのpx=0
      tileData = imgDataRight;
      px = 0;
      py = y;
    } else if (x < 256 && y === 256) {
      // 下端: 下隣接タイルのpy=0
      tileData = imgDataBottom;
      px = x;
      py = 0;
    } else {
      // 右下角: 右下隣接タイルの(0,0)
      tileData = imgDataBottomRight;
      px = 0;
      py = 0;
    }

    if (tileData) {
      const dataIndex = (py * 256 + px) * 4;
      const decoded = decodeRGBToElevation(tileData.data[dataIndex], tileData.data[dataIndex + 1], tileData.data[dataIndex + 2]);
      return decoded !== null ? decoded : 0;
    }
    // 隣接タイルが取得できない場合は、自タイルのクランプ値にフォールバック
    if (imgData) {
      const fallbackPx = Math.min(x, 255);
      const fallbackPy = Math.min(y, 255);
      const dataIndex = (fallbackPy * 256 + fallbackPx) * 4;
      const decoded = decodeRGBToElevation(imgData.data[dataIndex], imgData.data[dataIndex + 1], imgData.data[dataIndex + 2]);
      return decoded !== null ? decoded : 0;
    }
    return 0;
  };

  // 上面の頂点生成
  let vIndex = 0;
  for (let y = 0; y <= SEGMENTS; y++) {
    for (let x = 0; x <= SEGMENTS; x++) {
      const elev = getElevation(x, y);
      
      positions[vIndex * 3] = startX + x * dx;
      positions[vIndex * 3 + 1] = elev;
      positions[vIndex * 3 + 2] = startZ + y * dz;
      uvs[vIndex * 2] = x / SEGMENTS;
      uvs[vIndex * 2 + 1] = 1 - y / SEGMENTS;
      
      if (elev < minElevation) minElevation = elev;
      if (elev > maxElevation) maxElevation = elev;
      
      vIndex++;
    }
  }

  // 上面のインデックス生成
  for (let y = 0; y < SEGMENTS; y++) {
    for (let x = 0; x < SEGMENTS; x++) {
      const a = y * (SEGMENTS + 1) + x;
      const b = y * (SEGMENTS + 1) + x + 1;
      const c = (y + 1) * (SEGMENTS + 1) + x;
      const d = (y + 1) * (SEGMENTS + 1) + x + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // スカートの頂点とインデックスの生成
  let skirtVIndex = numVertices;

  const addSkirtQuad = (top1: number, top2: number) => {
    // スカート頂点のUVは対応する上面頂点と同一にする（側面にタイル端の色が伸びる）
    const copyUV = (dst: number, src: number) => {
      uvs[dst * 2] = uvs[src * 2];
      uvs[dst * 2 + 1] = uvs[src * 2 + 1];
    };
    copyUV(skirtVIndex, top1);
    copyUV(skirtVIndex + 1, top2);
    copyUV(skirtVIndex + 2, top1);
    copyUV(skirtVIndex + 3, top2);
    // 上面頂点の複製 (法線計算時に上面ポリゴンと共有させないため独立させる)
    positions[skirtVIndex * 3] = positions[top1 * 3];
    positions[skirtVIndex * 3 + 1] = positions[top1 * 3 + 1];
    positions[skirtVIndex * 3 + 2] = positions[top1 * 3 + 2];
    const st1 = skirtVIndex++;

    positions[skirtVIndex * 3] = positions[top2 * 3];
    positions[skirtVIndex * 3 + 1] = positions[top2 * 3 + 1];
    positions[skirtVIndex * 3 + 2] = positions[top2 * 3 + 2];
    const st2 = skirtVIndex++;

    // 底面頂点の追加 (-300m)
    positions[skirtVIndex * 3] = positions[top1 * 3];
    positions[skirtVIndex * 3 + 1] = positions[top1 * 3 + 1] - 300;
    positions[skirtVIndex * 3 + 2] = positions[top1 * 3 + 2];
    const sb1 = skirtVIndex++;

    positions[skirtVIndex * 3] = positions[top2 * 3];
    positions[skirtVIndex * 3 + 1] = positions[top2 * 3 + 1] - 300;
    positions[skirtVIndex * 3 + 2] = positions[top2 * 3 + 2];
    const sb2 = skirtVIndex++;

    // 表面が外側を向くようにインデックスを張る（法線を外向きにする巻き順）
    // st1(左上), st2(右上), sb1(左下), sb2(右下) の配置
    indices.push(st1, st2, sb1);
    indices.push(st2, sb2, sb1);
  };

  // 上端 (y=0), x: 0 -> SEGMENTS
  for (let x = 0; x < SEGMENTS; x++) {
    const top1 = x;
    const top2 = x + 1;
    addSkirtQuad(top1, top2);
  }
  // 右端 (x=SEGMENTS), y: 0 -> SEGMENTS
  for (let y = 0; y < SEGMENTS; y++) {
    const top1 = y * (SEGMENTS + 1) + SEGMENTS;
    const top2 = (y + 1) * (SEGMENTS + 1) + SEGMENTS;
    addSkirtQuad(top1, top2);
  }
  // 下端 (y=SEGMENTS), x: SEGMENTS -> 0 (逆順)
  for (let x = SEGMENTS; x > 0; x--) {
    const top1 = SEGMENTS * (SEGMENTS + 1) + x;
    const top2 = SEGMENTS * (SEGMENTS + 1) + x - 1;
    addSkirtQuad(top1, top2);
  }
  // 左端 (x=0), y: SEGMENTS -> 0 (逆順)
  for (let y = SEGMENTS; y > 0; y--) {
    const top1 = y * (SEGMENTS + 1);
    const top2 = (y - 1) * (SEGMENTS + 1);
    addSkirtQuad(top1, top2);
  }

  return {
    id,
    positions,
    uvs,
    indices: new Uint32Array(indices),
    offsetX,
    offsetZ,
    sizeX,
    sizeZ,
    minElevation: minElevation === Infinity ? 0 : minElevation,
    maxElevation: maxElevation === -Infinity ? 0 : maxElevation,
  };
}
