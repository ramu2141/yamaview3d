import {
  AppSettings,
  Bookmark,
  MapTileProvider,
  RoutePoint,
  Terrain3DSettings,
  TrackRoute,
} from '../../types';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_TERRAIN_3D_SETTINGS,
  normalizeBookmarkCategory,
} from '../../config/mapSettings';
import { calculateHorizontalDistance } from '../measure/measureUtil';
import { createZipArchive, extractZipTextEntries, ZipInputEntry } from './zipArchive';

/** バックアップZIPアーカイブのスキーマバージョン */
export const BACKUP_FORMAT_VERSION = 2;

export interface Visual2DBackupSettings {
  showHillshade: boolean;
  showElevationColor: boolean;
  elevationColorConfigId: string;
  elevationColorOpacity: number;
  show2DPeakLabels: boolean;
}

export interface Camera3DBackupSettings {
  cameraMode: 'FPV' | 'ORBIT';
  elevationScale: number;
}

export interface BackupPayload {
  bookmarks: Bookmark[];
  routes: TrackRoute[];
  appSettings: AppSettings;
  terrain3DSettings: Terrain3DSettings;
  profileResolution: number;
  tileProvider: MapTileProvider;
  visual2D?: Visual2DBackupSettings;
  camera3D?: Camera3DBackupSettings;
}

export interface RestoredBackupData {
  bookmarks: Bookmark[];
  routes: TrackRoute[];
  appSettings: AppSettings;
  terrain3DSettings: Terrain3DSettings;
  profileResolution?: number;
  tileProvider?: MapTileProvider;
  visual2D?: Partial<Visual2DBackupSettings>;
  camera3D?: Partial<Camera3DBackupSettings>;
}

/** routes/index.json に保存するルートのメタデータ（派生統計値は持たず座標CSVから再計算する） */
interface RouteIndexMeta {
  id: string;
  file: string;
  name: string;
  color: string;
  visible: boolean;
}

function serializeRoutePointsCsv(points: RoutePoint[]): string {
  const lines = ['lat,lng,elevation'];
  for (const pt of points) {
    const elevStr =
      typeof pt.elevation === 'number' && Number.isFinite(pt.elevation)
        ? String(Math.round(pt.elevation * 100) / 100)
        : '';
    lines.push(`${pt.lat},${pt.lng},${elevStr}`);
  }
  return lines.join('\n') + '\n';
}

function parseRoutePointsCsv(csvText: string): RoutePoint[] {
  const lines = csvText.split(/\r?\n/);
  const pts: RoutePoint[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || (i === 0 && line.startsWith('lat,'))) continue;
    const parts = line.split(',');
    if (parts.length < 2) continue;
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const elevRaw = parts[2]?.trim();
    const elev = elevRaw !== undefined && elevRaw !== '' ? Number(elevRaw) : undefined;
    pts.push({
      lat,
      lng,
      elevation: elev !== undefined && Number.isFinite(elev) ? elev : undefined,
    });
  }
  return pts;
}

/** 復元時に座標列から総距離・累積標高（上り／下り）を再計算する */
function computeRouteMetrics(points: RoutePoint[]): {
  distance: number;
  elevationGain: number;
  elevationLoss: number;
} {
  let distance = 0;
  let elevationGain = 0;
  let elevationLoss = 0;
  let lastElev: number | undefined;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (i > 0) {
      const prev = points[i - 1];
      distance += calculateHorizontalDistance(prev.lat, prev.lng, pt.lat, pt.lng);
    }
    if (typeof pt.elevation === 'number' && Number.isFinite(pt.elevation)) {
      if (lastElev !== undefined) {
        const diff = pt.elevation - lastElev;
        if (diff > 0) elevationGain += diff;
        else elevationLoss += Math.abs(diff);
      }
      lastElev = pt.elevation;
    }
  }

  return { distance, elevationGain, elevationLoss };
}

function sanitizeBookmarksArray(raw: unknown): Bookmark[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (b): b is Bookmark =>
        Boolean(b) &&
        typeof b === 'object' &&
        typeof (b as Bookmark).id === 'string' &&
        typeof (b as Bookmark).name === 'string' &&
        typeof (b as Bookmark).lat === 'number' &&
        Number.isFinite((b as Bookmark).lat) &&
        typeof (b as Bookmark).lng === 'number' &&
        Number.isFinite((b as Bookmark).lng)
    )
    .map((b) => ({
      ...b,
      category: normalizeBookmarkCategory(b.category),
    }));
}

// ---------------------------------------------------------------------------
// 分割格納 ZIP バックアップ生成 (settings.json + bookmarks.json + routes/index.json + routes/*.csv)
// ---------------------------------------------------------------------------

export async function createBackupZipArchive(payload: BackupPayload): Promise<Uint8Array> {
  const settingsDoc = {
    app: 'YamaView3D' as const,
    version: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    appSettings: payload.appSettings,
    terrain3DSettings: payload.terrain3DSettings,
    profileResolution: payload.profileResolution,
    tileProvider: payload.tileProvider,
    visual2D: payload.visual2D,
    camera3D: payload.camera3D,
  };

  const entries: ZipInputEntry[] = [
    {
      path: 'settings.json',
      content: JSON.stringify(settingsDoc, null, 2) + '\n',
    },
    {
      path: 'bookmarks.json',
      content:
        JSON.stringify(
          payload.bookmarks.map((b) => ({
            ...b,
            category: normalizeBookmarkCategory(b.category),
          })),
          null,
          2
        ) + '\n',
    },
  ];

  const routeIndex: RouteIndexMeta[] = [];
  payload.routes.forEach((route, idx) => {
    const safeId = route.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || `r${idx + 1}`;
    const seq = String(idx + 1).padStart(3, '0');
    const csvPath = `routes/${seq}_${safeId}.csv`;

    routeIndex.push({
      id: route.id,
      file: csvPath,
      name: route.name,
      color: route.color,
      visible: route.visible,
    });

    entries.push({
      path: csvPath,
      content: serializeRoutePointsCsv(route.points),
    });
  });

  entries.push({
    path: 'routes/index.json',
    content: JSON.stringify(routeIndex, null, 2) + '\n',
  });

  return createZipArchive(entries);
}

// ---------------------------------------------------------------------------
// ZIP（および旧 v1 JSON）バックアップからの復元
// ---------------------------------------------------------------------------

function normalizeSettingsFields(obj: Record<string, unknown>): Omit<
  RestoredBackupData,
  'bookmarks' | 'routes'
> {
  const appSettings: AppSettings = {
    ...DEFAULT_APP_SETTINGS,
    ...(obj.appSettings && typeof obj.appSettings === 'object'
      ? (obj.appSettings as Partial<AppSettings>)
      : {}),
  };

  const terrain3DSettings: Terrain3DSettings = {
    ...DEFAULT_TERRAIN_3D_SETTINGS,
    ...(obj.terrain3DSettings && typeof obj.terrain3DSettings === 'object'
      ? (obj.terrain3DSettings as Partial<Terrain3DSettings>)
      : {}),
  };

  const profileResolution =
    typeof obj.profileResolution === 'number' && Number.isFinite(obj.profileResolution)
      ? Math.max(10, Math.round(obj.profileResolution))
      : undefined;

  const validTiles: MapTileProvider[] = ['gsi-std', 'gsi-pale', 'gsi-photo', 'osm', 'none'];
  const tileProvider =
    typeof obj.tileProvider === 'string' && validTiles.includes(obj.tileProvider as MapTileProvider)
      ? (obj.tileProvider as MapTileProvider)
      : undefined;

  const visual2D =
    obj.visual2D && typeof obj.visual2D === 'object'
      ? (obj.visual2D as Partial<Visual2DBackupSettings>)
      : undefined;

  const camera3D =
    obj.camera3D && typeof obj.camera3D === 'object'
      ? (obj.camera3D as Partial<Camera3DBackupSettings>)
      : undefined;

  return {
    appSettings,
    terrain3DSettings,
    profileResolution,
    tileProvider,
    visual2D,
    camera3D,
  };
}

/** 旧 v1 単一JSON形式との後方互換パーサ */
export function parseLegacyBackupJson(jsonText: string): RestoredBackupData {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('バックアップJSONの解析に失敗しました。');
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('有効なバックアップデータではありません。');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.bookmarks) || !Array.isArray(obj.routes)) {
    throw new Error('バックアップデータに bookmarks または routes が含まれていません。');
  }

  const bookmarks = sanitizeBookmarksArray(obj.bookmarks);
  const routes = (obj.routes as TrackRoute[]).filter(
    (r) =>
      Boolean(r) &&
      typeof r.id === 'string' &&
      typeof r.name === 'string' &&
      Array.isArray(r.points)
  );

  return {
    bookmarks,
    routes,
    ...normalizeSettingsFields(obj),
  };
}

/**
 * バックアップファイル（.zip または旧 .json）のバイナリから全データを検証・復元する。
 */
export async function parseBackupArchiveBytes(bytes: Uint8Array): Promise<RestoredBackupData> {
  const isZip =
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05);

  if (!isZip) {
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseLegacyBackupJson(text);
  }

  const files = await extractZipTextEntries(bytes);
  const settingsText = files.get('settings.json');
  if (!settingsText) {
    throw new Error('バックアップZIP内に settings.json が見つかりません。');
  }

  let settingsObj: Record<string, unknown>;
  try {
    settingsObj = JSON.parse(settingsText) as Record<string, unknown>;
  } catch {
    throw new Error('settings.json の解析に失敗しました。');
  }

  let bookmarks: Bookmark[] = [];
  const bookmarksJsonText = files.get('bookmarks.json');
  if (bookmarksJsonText) {
    let parsedBookmarks: unknown;
    try {
      parsedBookmarks = JSON.parse(bookmarksJsonText);
    } catch {
      throw new Error('bookmarks.json の解析に失敗しました。');
    }
    bookmarks = sanitizeBookmarksArray(parsedBookmarks);
  }

  const routesIndexText = files.get('routes/index.json');
  const routes: TrackRoute[] = [];
  if (routesIndexText) {
    let indexList: unknown;
    try {
      indexList = JSON.parse(routesIndexText);
    } catch {
      throw new Error('routes/index.json の解析に失敗しました。');
    }
    if (Array.isArray(indexList)) {
      for (const item of indexList) {
        if (!item || typeof item !== 'object') continue;
        const meta = item as RouteIndexMeta;
        if (typeof meta.id !== 'string' || typeof meta.name !== 'string') continue;
        const csvContent = typeof meta.file === 'string' ? files.get(meta.file) : undefined;
        const points = csvContent ? parseRoutePointsCsv(csvContent) : [];
        const metrics = computeRouteMetrics(points);

        routes.push({
          id: meta.id,
          name: meta.name,
          color: typeof meta.color === 'string' ? meta.color : '#38bdf8',
          visible: typeof meta.visible === 'boolean' ? meta.visible : true,
          points,
          distance: metrics.distance,
          elevationGain: metrics.elevationGain,
          elevationLoss: metrics.elevationLoss,
        });
      }
    }
  }

  return {
    bookmarks,
    routes,
    ...normalizeSettingsFields(settingsObj),
  };
}
