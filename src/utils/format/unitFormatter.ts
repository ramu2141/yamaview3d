import { CoordFormat, UnitSystem } from '../../types';

export const METERS_TO_FEET = 3.280839895;
export const METERS_PER_MILE = 1609.344;
export const KM_TO_MILES = 1000 / METERS_PER_MILE;

const DIRECTION_LABELS_8 = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'] as const;

/**
 * 標高値(m)を指定単位系の数値へ変換する。
 */
export function convertElevation(meters: number, unitSystem: UnitSystem): number {
  return unitSystem === 'imperial' ? meters * METERS_TO_FEET : meters;
}

/**
 * 標高の単位ラベル（'m' または 'ft'）を返す。
 */
export function elevationUnitLabel(unitSystem: UnitSystem): 'm' | 'ft' {
  return unitSystem === 'imperial' ? 'ft' : 'm';
}

/**
 * 標高値(m)を単位付き文字列に整形する。
 */
export function formatElevation(meters: number, unitSystem: UnitSystem = 'metric', decimals: number = 0): string {
  const val = convertElevation(meters, unitSystem);
  const unit = elevationUnitLabel(unitSystem);
  if (decimals <= 0) {
    return `${Math.round(val).toLocaleString()} ${unit}`;
  }
  return `${val.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ${unit}`;
}

/**
 * 符号付きの標高差(m)を単位付き文字列に整形する（例: "+120 m", "-45 m"）。
 */
export function formatSignedElevation(meters: number, unitSystem: UnitSystem = 'metric'): string {
  const rounded = Math.round(convertElevation(meters, unitSystem));
  const unit = elevationUnitLabel(unitSystem);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toLocaleString()} ${unit}`;
}

/**
 * 距離(km)を指定単位系の長距離単位（km または mi）へ変換する。
 */
export function convertDistanceKm(km: number, unitSystem: UnitSystem): number {
  return unitSystem === 'imperial' ? km * KM_TO_MILES : km;
}

/**
 * 長距離の単位ラベル（'km' または 'mi'）を返す。
 */
export function distanceMajorUnitLabel(unitSystem: UnitSystem): 'km' | 'mi' {
  return unitSystem === 'imperial' ? 'mi' : 'km';
}

/**
 * 距離(m)を距離スケールと単位系に応じた文字列に整形する。
 */
export function formatDistance(meters: number, unitSystem: UnitSystem = 'metric'): string {
  if (unitSystem === 'imperial') {
    const miles = meters / METERS_PER_MILE;
    if (miles >= 0.2) {
      return `${miles.toFixed(2)} mi`;
    }
    return `${Math.round(meters * METERS_TO_FEET).toLocaleString()} ft`;
  }
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters).toLocaleString()} m`;
}

/**
 * 単一の緯度または経度を指定形式（10進数 / 60進数 DMS）で整形する。
 */
export function formatCoordinate(val: number, isLat: boolean, format: CoordFormat = 'dms'): string {
  const dir = isLat ? (val >= 0 ? 'N' : 'S') : val >= 0 ? 'E' : 'W';
  const abs = Math.abs(val);

  if (format === 'decimal') {
    return `${abs.toFixed(4)}° ${dir}`;
  }

  // 度分秒（秒は小数第1位まで、繰り上がり処理付き）
  const totalTenthsOfSec = Math.round(abs * 36000);
  const deg = Math.floor(totalTenthsOfSec / 36000);
  const remAfterDeg = totalTenthsOfSec % 36000;
  const min = Math.floor(remAfterDeg / 600);
  const sec = (remAfterDeg % 600) / 10;

  const minStr = String(min).padStart(2, '0');
  const secStr = sec.toFixed(1).padStart(4, '0');
  return `${deg}°${minStr}'${secStr}" ${dir}`;
}

/**
 * 緯度・経度ペアを指定形式で整形する。
 */
export function formatCoordPair(lat: number, lng: number, format: CoordFormat = 'dms', separator: string = ' '): string {
  return `${formatCoordinate(lat, true, format)}${separator}${formatCoordinate(lng, false, format)}`;
}

/**
 * 任意の角度(deg)を [0, 360) の整数角度に正規化する。
 */
export function normalizeAzimuthDeg(deg: number): number {
  return ((Math.round(deg) % 360) + 360) % 360;
}

/**
 * 方位角(deg, 北=0° 時計回り)から8方位ラベル（北・北東・東…）を返す。
 */
export function azimuthToDirectionLabel(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  const idx = Math.round(norm / 45) % 8;
  return DIRECTION_LABELS_8[idx];
}

/**
 * 方位角を方角表記付き文字列（例: "45° (北東)"）に整形する。
 */
export function formatAzimuth(deg: number): string {
  const normInt = normalizeAzimuthDeg(deg);
  return `${normInt}° (${azimuthToDirectionLabel(normInt)})`;
}
