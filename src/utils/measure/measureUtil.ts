export interface MeasurementResult {
  startLat: number;
  startLng: number;
  startElevation?: number | null;
  endLat: number;
  endLng: number;
  endElevation?: number | null;
  horizontalDistance: number; // m (水平距離)
  straightDistance: number;   // m (3D直線距離)
  elevationDiff: number;      // m (標高差)
  bearing: number;            // deg (方位角: 0~360)
  slopeDeg: number;           // deg (傾斜角)
  slopePercent: number;       // % (勾配)
}

const R = 6371000; // 地球の平均半径 (m)

/**
 * Haversine 公式による2点間の水平大円距離 (m)
 */
export function calculateHorizontalDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * 始点から終点への方位角 (0°〜360°)
 */
export function calculateBearing(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const y = Math.sin(((lng2 - lng1) * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180);
  const x =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.cos(((lng2 - lng1) * Math.PI) / 180);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

/**
 * 2点間の総合計測情報
 */
export function computeMeasurement(
  startLat: number,
  startLng: number,
  startElev: number | null,
  endLat: number,
  endLng: number,
  endElev: number | null
): MeasurementResult {
  const horizontalDistance = calculateHorizontalDistance(startLat, startLng, endLat, endLng);
  const bearing = calculateBearing(startLat, startLng, endLat, endLng);

  let elevationDiff = 0;
  let straightDistance = horizontalDistance;
  let slopeDeg = 0;
  let slopePercent = 0;

  if (startElev !== null && endElev !== null) {
    elevationDiff = endElev - startElev;
    straightDistance = Math.sqrt(
      horizontalDistance * horizontalDistance + elevationDiff * elevationDiff
    );

    if (horizontalDistance > 0) {
      slopeDeg = (Math.atan2(Math.abs(elevationDiff), horizontalDistance) * 180) / Math.PI;
      slopePercent = (Math.abs(elevationDiff) / horizontalDistance) * 100;
    }
  }

  return {
    startLat,
    startLng,
    startElevation: startElev,
    endLat,
    endLng,
    endElevation: endElev,
    horizontalDistance,
    straightDistance,
    elevationDiff,
    bearing,
    slopeDeg,
    slopePercent,
  };
}

/**
 * ルートポイントを指定された間隔（m）で線形補間する
 * @param points 元のルートポイント配列
 * @param resolution 分割間隔（メートル）
 * @returns 補間されたポイント配列（標高データは補間しない）
 */
export function interpolatePoints(
  points: { lat: number; lng: number }[],
  resolution: number
): { lat: number; lng: number; isInterpolated?: boolean }[] {
  if (points.length < 2) return points;

  const result: { lat: number; lng: number; isInterpolated?: boolean }[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];

    result.push({ ...p1 }); // 始点を追加

    const dist = calculateHorizontalDistance(p1.lat, p1.lng, p2.lat, p2.lng);
    if (dist > resolution) {
      const segments = Math.ceil(dist / resolution);
      const latStep = (p2.lat - p1.lat) / segments;
      const lngStep = (p2.lng - p1.lng) / segments;

      for (let j = 1; j < segments; j++) {
        result.push({
          lat: p1.lat + latStep * j,
          lng: p1.lng + lngStep * j,
          isInterpolated: true,
        });
      }
    }
  }

  // 終点を追加
  result.push({ ...points[points.length - 1] });

  return result;
}

export interface ElevationProfileStats {
  elevationGain: number; // m
  elevationLoss: number; // m
  maxElevation: number;  // m
  minElevation: number;  // m
}

/**
 * 標高配列(m)から累積上り・累積下り・最高標高・最低標高を算出する。
 */
export function computeElevationProfileStats(elevations: number[]): ElevationProfileStats {
  if (elevations.length === 0) {
    return { elevationGain: 0, elevationLoss: 0, maxElevation: 0, minElevation: 0 };
  }

  let elevationGain = 0;
  let elevationLoss = 0;
  let maxElevation = elevations[0];
  let minElevation = elevations[0];

  for (let i = 0; i < elevations.length; i++) {
    const elev = elevations[i];
    if (elev > maxElevation) maxElevation = elev;
    if (elev < minElevation) minElevation = elev;

    if (i > 0) {
      const diff = elev - elevations[i - 1];
      if (diff > 0) {
        elevationGain += diff;
      } else if (diff < 0) {
        elevationLoss += Math.abs(diff);
      }
    }
  }

  return { elevationGain, elevationLoss, maxElevation, minElevation };
}
