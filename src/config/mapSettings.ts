import {
  BaseTileProvider,
  Terrain3DSettings,
  AppSettings,
  PeakLabelDensity,
  AccentColorId,
  BookmarkCategory,
} from '../types';

/**
 * 背景地図タイルの定義。2D（MapLibre）と3D（地形テクスチャ）で共用する。
 */
export const TILE_PROVIDERS: Record<BaseTileProvider, { name: string; url: string; attribution: string; maxZoom: number }> = {
  'gsi-std': {
    name: '国土地理院 標準',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>',
    maxZoom: 18,
  },
  'gsi-pale': {
    name: '国土地理院 淡色',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>',
    maxZoom: 18,
  },
  'gsi-photo': {
    name: '国土地理院 写真',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>',
    maxZoom: 18,
  },
  'osm': {
    name: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  },
};

/** 3Dビュー描画パラメータの既定値 */
export const DEFAULT_TERRAIN_3D_SETTINGS: Terrain3DSettings = {
  surface: 'gsi-photo',
  solidColor: '#8fa37a',
  wireframe: false,
  sunAzimuth: 135,
  sunAltitude: 35,
  sunIntensity: 1.6,
  ambientIntensity: 0.45,
  fogEnabled: true,
  fogLevel: 30,
  fov: 60,
  showOverlays: true,
  showPeakLabels: true,
  peakLabelRangeKm: 25,
  peakLabelDensity: 'medium',
};

/** 3D山名ラベルの表示量オプション（3段階） */
export const PEAK_DENSITY_OPTIONS: { id: PeakLabelDensity; label: string; description: string }[] = [
  { id: 'low', label: '少なめ', description: '主要な名峰・高山のみを厳選して表示' },
  { id: 'medium', label: '標準', description: '優先度順に重なりを避けてバランス表示' },
  { id: 'all', label: 'すべて', description: '遠方のマイナーな低山も含めすべて表示' },
];

/** 3Dカメラ対地高度（AGL: 地表からの高さ）プリセット */
export const AGL_PRESETS: { id: string; label: string; agl: number }[] = [
  { id: '10m', label: '10m', agl: 10 },
  { id: '50m', label: '50m', agl: 50 },
  { id: '200m', label: '200m', agl: 200 },
  { id: '500m', label: '500m', agl: 500 },
  { id: '1000m', label: '1000m', agl: 1000 },
];

/** 太陽光プリセット（方位角・仰角） */
export const SUN_PRESETS: { id: string; name: string; azimuth: number; altitude: number }[] = [
  { id: 'morning', name: '朝', azimuth: 95, altitude: 12 },
  { id: 'noon', name: '昼', azimuth: 180, altitude: 60 },
  { id: 'evening', name: '夕', azimuth: 265, altitude: 10 },
  { id: 'northwest', name: '北西光源', azimuth: 315, altitude: 40 },
];

/** アクセントカラー（強調色）プリセット定義（ダーク／ライト各テーマに最適化したトークン） */
export interface AccentPaletteTokens {
  primary: string;
  onPrimary: string;
  hover: string;
  glow: string;
  borderAccent: string;
  gradientEnd: string;
}

export interface AccentColorPreset {
  id: AccentColorId;
  name: string;
  swatch: string;
  dark: AccentPaletteTokens;
  light: AccentPaletteTokens;
}

export const ACCENT_COLOR_PRESETS: AccentColorPreset[] = [
  {
    id: 'sky',
    name: 'スカイブルー',
    swatch: '#38bdf8',
    dark: {
      primary: '#38bdf8',
      onPrimary: '#0f141c',
      hover: '#0284c7',
      glow: 'rgba(56, 189, 248, 0.22)',
      borderAccent: 'rgba(56, 189, 248, 0.42)',
      gradientEnd: '#818cf8',
    },
    light: {
      primary: '#0284c7',
      onPrimary: '#ffffff',
      hover: '#0369a1',
      glow: 'rgba(2, 132, 199, 0.14)',
      borderAccent: 'rgba(2, 132, 199, 0.45)',
      gradientEnd: '#4f46e5',
    },
  },
  {
    id: 'emerald',
    name: 'フォレスト',
    swatch: '#10b981',
    dark: {
      primary: '#34d399',
      onPrimary: '#052e16',
      hover: '#059669',
      glow: 'rgba(52, 211, 153, 0.20)',
      borderAccent: 'rgba(52, 211, 153, 0.42)',
      gradientEnd: '#2dd4bf',
    },
    light: {
      primary: '#059669',
      onPrimary: '#ffffff',
      hover: '#047857',
      glow: 'rgba(5, 150, 105, 0.14)',
      borderAccent: 'rgba(5, 150, 105, 0.45)',
      gradientEnd: '#0d9488',
    },
  },
  {
    id: 'teal',
    name: 'ティール',
    swatch: '#14b8a6',
    dark: {
      primary: '#2dd4bf',
      onPrimary: '#042f2e',
      hover: '#0d9488',
      glow: 'rgba(45, 212, 191, 0.20)',
      borderAccent: 'rgba(45, 212, 191, 0.42)',
      gradientEnd: '#38bdf8',
    },
    light: {
      primary: '#0d9488',
      onPrimary: '#ffffff',
      hover: '#0f766e',
      glow: 'rgba(13, 148, 136, 0.14)',
      borderAccent: 'rgba(13, 148, 136, 0.45)',
      gradientEnd: '#0284c7',
    },
  },
  {
    id: 'indigo',
    name: 'インディゴ',
    swatch: '#6366f1',
    dark: {
      primary: '#818cf8',
      onPrimary: '#0f141c',
      hover: '#4f46e5',
      glow: 'rgba(129, 140, 248, 0.22)',
      borderAccent: 'rgba(129, 140, 248, 0.45)',
      gradientEnd: '#c084fc',
    },
    light: {
      primary: '#4f46e5',
      onPrimary: '#ffffff',
      hover: '#4338ca',
      glow: 'rgba(79, 70, 229, 0.14)',
      borderAccent: 'rgba(79, 70, 229, 0.45)',
      gradientEnd: '#7c3aed',
    },
  },
  {
    id: 'amber',
    name: 'アンバー',
    swatch: '#f59e0b',
    dark: {
      primary: '#fbbf24',
      onPrimary: '#1c1917',
      hover: '#d97706',
      glow: 'rgba(251, 191, 36, 0.20)',
      borderAccent: 'rgba(251, 191, 36, 0.42)',
      gradientEnd: '#fb923c',
    },
    light: {
      primary: '#b45309',
      onPrimary: '#ffffff',
      hover: '#92400e',
      glow: 'rgba(180, 83, 9, 0.14)',
      borderAccent: 'rgba(180, 83, 9, 0.45)',
      gradientEnd: '#ea580c',
    },
  },
  {
    id: 'orange',
    name: 'バーミリオン',
    swatch: '#f97316',
    dark: {
      primary: '#fb923c',
      onPrimary: '#1c1917',
      hover: '#ea580c',
      glow: 'rgba(251, 146, 60, 0.20)',
      borderAccent: 'rgba(251, 146, 60, 0.42)',
      gradientEnd: '#f43f5e',
    },
    light: {
      primary: '#c2410c',
      onPrimary: '#ffffff',
      hover: '#9a3412',
      glow: 'rgba(194, 65, 12, 0.14)',
      borderAccent: 'rgba(194, 65, 12, 0.45)',
      gradientEnd: '#e11d48',
    },
  },
  {
    id: 'rose',
    name: 'ローズ',
    swatch: '#f43f5e',
    dark: {
      primary: '#fb7185',
      onPrimary: '#1f0910',
      hover: '#e11d48',
      glow: 'rgba(251, 113, 133, 0.20)',
      borderAccent: 'rgba(251, 113, 133, 0.42)',
      gradientEnd: '#c084fc',
    },
    light: {
      primary: '#e11d48',
      onPrimary: '#ffffff',
      hover: '#be123c',
      glow: 'rgba(225, 29, 72, 0.14)',
      borderAccent: 'rgba(225, 29, 72, 0.45)',
      gradientEnd: '#9333ea',
    },
  },
  {
    id: 'slate',
    name: 'スレート',
    swatch: '#64748b',
    dark: {
      primary: '#e2e8f0',
      onPrimary: '#0f172a',
      hover: '#94a3b8',
      glow: 'rgba(226, 232, 240, 0.16)',
      borderAccent: 'rgba(226, 232, 240, 0.40)',
      gradientEnd: '#94a3b8',
    },
    light: {
      primary: '#334155',
      onPrimary: '#ffffff',
      hover: '#1e293b',
      glow: 'rgba(51, 65, 85, 0.12)',
      borderAccent: 'rgba(51, 65, 85, 0.40)',
      gradientEnd: '#64748b',
    },
  },
];

/** 設定画面にアクセントカラー選択UIを表示するか（将来復活できるよう定義・コードは保持） */
export const ENABLE_ACCENT_COLOR_PICKER = false;

/** アプリ全体設定の既定値 */
export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  accentColor: 'teal',
  unitSystem: 'metric',
  coordFormat: 'dms',
  demCacheMaxTiles: 500,
};

/** ブックマークカテゴリの定義（JSON保存用の英語IDとアプリUI表示用の日本語ラベル） */
export const BOOKMARK_CATEGORIES: { id: BookmarkCategory; label: string }[] = [
  { id: 'peak', label: '山頂' },
  { id: 'trailhead', label: '登山口' },
  { id: 'hut', label: '山小屋' },
  { id: 'viewpoint', label: '展望地' },
  { id: 'other', label: 'その他' },
];

const LEGACY_CATEGORY_MAP: Record<string, BookmarkCategory> = {
  peak: 'peak',
  山頂: 'peak',
  trailhead: 'trailhead',
  登山口: 'trailhead',
  hut: 'hut',
  山小屋: 'hut',
  viewpoint: 'viewpoint',
  展望地: 'viewpoint',
  other: 'other',
  その他: 'other',
};

/**
 * 保存値または旧日本語カテゴリ名を正規の英語 BookmarkCategory に変換する。
 */
export function normalizeBookmarkCategory(raw?: string | null): BookmarkCategory | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return LEGACY_CATEGORY_MAP[trimmed] ?? 'other';
}

/** ルート作成・編集用の推奨カラーパレット */
export const ROUTE_COLOR_PRESETS: { id: string; name: string; color: string }[] = [
  { id: 'sky', name: 'スカイブルー', color: '#38bdf8' },
  { id: 'emerald', name: 'エメラルド', color: '#10b981' },
  { id: 'amber', name: 'アンバー', color: '#f59e0b' },
  { id: 'rose', name: 'ローズレッド', color: '#f43f5e' },
  { id: 'violet', name: 'バイオレット', color: '#a855f7' },
  { id: 'orange', name: 'オレンジ', color: '#fb923c' },
];
