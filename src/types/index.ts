export type AppMode = '2D' | '3D' | 'PROFILE';

/** 実タイルURLを持つ背景地図プロバイダ（2D/3D共用） */
export type BaseTileProvider = 'gsi-std' | 'gsi-pale' | 'gsi-photo' | 'osm';

/** 2Dビューの背景地図選択（'none' は背景地図なしの標高・陰影のみ表示モード） */
export type MapTileProvider = BaseTileProvider | 'none';

/** 3D地形表面の描画方式。地図タイルテクスチャ / 標高色分け / 単色 */
export type Terrain3DSurface = BaseTileProvider | 'elevation-color' | 'solid';

/** 3D山名ラベルの表示量（少なめ: 主要峰のみ / 標準: バランス / すべて: 遠方の低山も含め全表示） */
export type PeakLabelDensity = 'low' | 'medium' | 'all';

/** 3Dビューの描画パラメータ（地形・ライティング・大気設定） */
export interface Terrain3DSettings {
  surface: Terrain3DSurface;
  /** surface === 'solid' 時の色 (#rrggbb) */
  solidColor: string;
  wireframe: boolean;
  /** 太陽方位角 (deg, 北=0 時計回り) */
  sunAzimuth: number;
  /** 太陽仰角 (deg) */
  sunAltitude: number;
  sunIntensity: number;
  ambientIntensity: number;
  fogEnabled: boolean;
  /** フォグ濃度レベル (0-100) */
  fogLevel: number;
  /** カメラ画角 FOV (deg, 20-100) */
  fov: number;
  /** 3D上にルート・保存地点マーカーを重畳表示するか */
  showOverlays: boolean;
  /** 3D上に山名ラベル（山座同定）を表示するか */
  showPeakLabels: boolean;
  /** 山名ラベルの最大表示距離 (km, 10-50) */
  peakLabelRangeKm: number;
  /** 山名ラベルの表示量（3段階） */
  peakLabelDensity: PeakLabelDensity;
}

export interface CursorPosition {
  lng: number;
  lat: number;
  elevation: number | null;
}

export interface Camera3DPosition {
  lng: number;
  lat: number;
  altitude: number; // 海抜標高 (m)
  agl: number;      // 地表からの高さ / 対地高度 (m)
  azimuth: number;  // 方位角 (deg)
  pitch: number;    // 仰角 (deg)
  fov: number;      // 画角 (deg)
}

/** ブックマーク地点のカテゴリ識別子（JSON保存値） */
export type BookmarkCategory = 'peak' | 'trailhead' | 'hut' | 'viewpoint' | 'other';

export interface Bookmark {
  id: string;
  name: string;
  lat: number;
  lng: number;
  elevation?: number;
  category?: BookmarkCategory;
  note?: string;
  createdAt: string;
}

export interface RoutePoint {
  lat: number;
  lng: number;
  elevation?: number;
}

export interface TrackRoute {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  points: RoutePoint[];
  distance: number;       // メートル
  elevationGain: number; // 上り累積 (m)
  elevationLoss: number; // 下り累積 (m)
}

/** 地図のバウンディングボックス移動ターゲット（ルート選択時などの全体表示用） */
export interface MapBoundsTarget {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
  centerLat: number;
  centerLng: number;
  /** 同一ルートの再クリックでも移動を発火させるための連番 */
  seq: number;
}

export interface SearchResult {
  title: string;
  lat: number;
  lng: number;
  /** 都道府県・市区町村名（例: "東京都 西多摩郡奥多摩町"） */
  location?: string;
  /** 国土地理院検索レスポンスに含まれる5桁自治体コード（存在する場合） */
  addressCode?: string;
}

/** 距離・標高の単位系（メートル法 / ヤード・ポンド法） */
export type UnitSystem = 'metric' | 'imperial';

/** 緯度・経度の表示形式（10進数 / 60進数・度分秒） */
export type CoordFormat = 'decimal' | 'dms';

/** UIテーマ設定（OS設定に連動 / ダークテーマ / ライトテーマ） */
export type ThemeMode = 'system' | 'dark' | 'light';

/** UIアクセントカラー（強調色）プリセットID */
export type AccentColorId =
  | 'sky'
  | 'emerald'
  | 'teal'
  | 'indigo'
  | 'amber'
  | 'orange'
  | 'rose'
  | 'slate';

/** アプリ全体の設定 */
export interface AppSettings {
  theme: ThemeMode;
  accentColor: AccentColorId;
  unitSystem: UnitSystem;
  coordFormat: CoordFormat;
  /** DEM標高タイルのメモリキャッシュ上限枚数 */
  demCacheMaxTiles: number;
}
