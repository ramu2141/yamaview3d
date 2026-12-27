import { JAPAN_MAJOR_PEAKS, PeakInfo } from '../../data/japanMajorPeaks';
import { calculateHorizontalDistance } from '../measure/measureUtil';

const OVERPASS_API_URL = 'https://overpass-api.de/api/interpreter';
const DEDUP_DISTANCE_M = 280;
/** キャッシュ単位とする緯度・経度グリッド幅（0.25度 ≒ 約27km × 23km） */
const CELL_DEG = 0.25;
/** 1回のBBoxクエリで許容する最大スパン（度）。過度な広域リクエストを防止する */
const MAX_BBOX_SPAN_DEG = 1.2;

const osmPeakCellCache = new Map<string, PeakInfo[]>();
const pendingQueryCache = new Map<string, Promise<void>>();

function cellKeyOf(cellLatIdx: number, cellLngIdx: number): string {
  return `${cellLatIdx}_${cellLngIdx}`;
}

/**
 * 内蔵の主要山岳データセット (japanMajorPeaks.json) から、指定中心座標から maxRangeKm 以内の山岳を抽出する。
 */
export function getBuiltInNearbyPeaks(centerLat: number, centerLng: number, maxRangeKm: number): PeakInfo[] {
  const maxMeters = maxRangeKm * 1000;
  const latDegMargin = maxRangeKm / 105;
  const lngDegMargin = maxRangeKm / (105 * Math.max(0.3, Math.cos((centerLat * Math.PI) / 180)));

  return JAPAN_MAJOR_PEAKS.filter((p) => {
    if (Math.abs(p.lat - centerLat) > latDegMargin || Math.abs(p.lng - centerLng) > lngDegMargin) {
      return false;
    }
    return calculateHorizontalDistance(centerLat, centerLng, p.lat, p.lng) <= maxMeters;
  });
}

/**
 * 内蔵の主要山岳データセットから、指定矩形（南・西・北・東）に含まれる山岳を抽出する（2D地図用）。
 */
export function getBuiltInPeaksInBbox(south: number, west: number, north: number, east: number): PeakInfo[] {
  return JAPAN_MAJOR_PEAKS.filter(
    (p) => p.lat >= south && p.lat <= north && p.lng >= west && p.lng <= east
  );
}

/**
 * 指定矩形（南・西・北・東）を 0.25° グリッドセル単位で Overpass API から取得・キャッシュし、
 * 矩形内の全 OSM natural=peak ノードを返す。
 * これにより 50km 遠方のマイナーな低山も含めて高速かつキャッシュ効率よく取得できる。
 */
export async function fetchOsmPeaksInBbox(
  south: number,
  west: number,
  north: number,
  east: number
): Promise<PeakInfo[]> {
  const latSpan = north - south;
  const lngSpan = east - west;
  if (latSpan <= 0 || lngSpan <= 0 || latSpan > MAX_BBOX_SPAN_DEG || lngSpan > MAX_BBOX_SPAN_DEG) {
    return [];
  }

  const minLatIdx = Math.floor(south / CELL_DEG);
  const maxLatIdx = Math.floor(north / CELL_DEG);
  const minLngIdx = Math.floor(west / CELL_DEG);
  const maxLngIdx = Math.floor(east / CELL_DEG);

  const missingCells: { latIdx: number; lngIdx: number }[] = [];
  for (let li = minLatIdx; li <= maxLatIdx; li++) {
    for (let gi = minLngIdx; gi <= maxLngIdx; gi++) {
      if (!osmPeakCellCache.has(cellKeyOf(li, gi))) {
        missingCells.push({ latIdx: li, lngIdx: gi });
      }
    }
  }

  if (missingCells.length > 0) {
    let mMinLat = Infinity;
    let mMaxLat = -Infinity;
    let mMinLng = Infinity;
    let mMaxLng = -Infinity;
    for (const c of missingCells) {
      if (c.latIdx < mMinLat) mMinLat = c.latIdx;
      if (c.latIdx > mMaxLat) mMaxLat = c.latIdx;
      if (c.lngIdx < mMinLng) mMinLng = c.lngIdx;
      if (c.lngIdx > mMaxLng) mMaxLng = c.lngIdx;
    }

    const qSouth = (mMinLat * CELL_DEG).toFixed(4);
    const qNorth = ((mMaxLat + 1) * CELL_DEG).toFixed(4);
    const qWest = (mMinLng * CELL_DEG).toFixed(4);
    const qEast = ((mMaxLng + 1) * CELL_DEG).toFixed(4);
    const queryKey = `${qSouth}_${qWest}_${qNorth}_${qEast}`;

    if (!pendingQueryCache.has(queryKey)) {
      const task = (async () => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);
        try {
          const query = `[out:json][timeout:12];node["natural"="peak"]["name"](${qSouth},${qWest},${qNorth},${qEast});out body 2500;`;
          const res = await fetch(OVERPASS_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            body: `data=${encodeURIComponent(query)}`,
            signal: controller.signal,
          });
          if (!res.ok) return;
          const json = await res.json();
          if (!Array.isArray(json?.elements)) return;

          // 対象セルを空配列で初期化（ピーク0件の海域セル等への再リクエスト防止）
          const buckets = new Map<string, PeakInfo[]>();
          for (let li = mMinLat; li <= mMaxLat; li++) {
            for (let gi = mMinLng; gi <= mMaxLng; gi++) {
              buckets.set(cellKeyOf(li, gi), []);
            }
          }

          for (const el of json.elements) {
            const name = el?.tags?.['name:ja'] || el?.tags?.name;
            const lat = Number(el?.lat);
            const lng = Number(el?.lon);
            if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

            const rawEle = el?.tags?.ele
              ? parseFloat(String(el.tags.ele).replace(/[^\d.-]/g, ''))
              : NaN;
            const peak: PeakInfo = {
              id: `osm-${el.id}`,
              name: String(name).trim(),
              lat,
              lng,
              elevation: Number.isFinite(rawEle) ? Math.round(rawEle) : 0,
              prominent: Boolean(el?.tags?.wikidata || el?.tags?.wikipedia),
            };

            const cKey = cellKeyOf(Math.floor(lat / CELL_DEG), Math.floor(lng / CELL_DEG));
            const bucket = buckets.get(cKey);
            if (bucket) {
              bucket.push(peak);
            }
          }

          for (const [k, list] of buckets.entries()) {
            osmPeakCellCache.set(k, list);
          }
        } catch {
          // 通信失敗時はキャッシュ登録せず次回リトライ可能にする
        } finally {
          clearTimeout(timeoutId);
          pendingQueryCache.delete(queryKey);
        }
      })();
      pendingQueryCache.set(queryKey, task);
    }

    await pendingQueryCache.get(queryKey);
  }

  const collected: PeakInfo[] = [];
  const seenIds = new Set<string>();
  for (let li = minLatIdx; li <= maxLatIdx; li++) {
    for (let gi = minLngIdx; gi <= maxLngIdx; gi++) {
      const cellList = osmPeakCellCache.get(cellKeyOf(li, gi));
      if (!cellList) continue;
      for (const pk of cellList) {
        if (
          !seenIds.has(pk.id) &&
          pk.lat >= south &&
          pk.lat <= north &&
          pk.lng >= west &&
          pk.lng <= east
        ) {
          seenIds.add(pk.id);
          collected.push(pk);
        }
      }
    }
  }
  return collected;
}

/**
 * 指定中心座標から radiusKm 以内をカバーする矩形で OSM の山座を取得する（最大半径 50km 対応）。
 */
export async function fetchOsmPeaksAround(
  centerLat: number,
  centerLng: number,
  radiusKm: number = 25
): Promise<PeakInfo[]> {
  const clampedKm = Math.max(5, Math.min(50, radiusKm));
  const dLat = clampedKm / 111;
  const dLng = clampedKm / (111 * Math.max(0.3, Math.cos((centerLat * Math.PI) / 180)));
  return fetchOsmPeaksInBbox(
    centerLat - dLat,
    centerLng - dLng,
    centerLat + dLat,
    centerLng + dLng
  );
}

/**
 * 内蔵データセットと OSM 取得ピークをマージし、同一山頂（近接重複）を排除した配列を返す。
 */
export function mergeAndFilterPeaks(
  builtIn: PeakInfo[],
  osmPeaks: PeakInfo[],
  centerLat: number,
  centerLng: number,
  maxRangeKm: number
): PeakInfo[] {
  const maxMeters = maxRangeKm * 1000;
  const merged: PeakInfo[] = [...builtIn];

  for (const osm of osmPeaks) {
    const distFromCenter = calculateHorizontalDistance(centerLat, centerLng, osm.lat, osm.lng);
    if (distFromCenter > maxMeters) continue;

    const isDuplicate = merged.some(
      (existing) =>
        calculateHorizontalDistance(existing.lat, existing.lng, osm.lat, osm.lng) < DEDUP_DISTANCE_M
    );
    if (!isDuplicate) {
      merged.push(osm);
    }
  }

  return merged;
}

/**
 * 2D地図用: 矩形範囲内の内蔵ピークと OSM ピークをマージして重複排除した配列を返す。
 */
export function mergePeaksInBbox(builtIn: PeakInfo[], osmPeaks: PeakInfo[]): PeakInfo[] {
  const merged: PeakInfo[] = [...builtIn];
  for (const osm of osmPeaks) {
    const isDuplicate = merged.some(
      (existing) =>
        calculateHorizontalDistance(existing.lat, existing.lng, osm.lat, osm.lng) < DEDUP_DISTANCE_M
    );
    if (!isDuplicate) {
      merged.push(osm);
    }
  }
  return merged;
}
