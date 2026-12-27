import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { Header } from './components/header/Header';
import { MapView } from './components/map/MapView';
import { SidePanel } from './components/sidepanel/SidePanel';
import { StatusBar } from './components/statusbar/StatusBar';
import { JumpModal } from './components/modals/JumpModal';
import { MeasureModal } from './components/modals/MeasureModal';
import { BookmarkModal } from './components/modals/BookmarkModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { RouteSaveModal } from './components/modals/RouteSaveModal';
import type { AglPresetCommand } from './components/map/Map3DView';

// 初期2D表示のバンドルを軽量化するため、Three.js系(3D)とRecharts系(断面図)を遅延読み込みする
const Map3DView = lazy(() => import('./components/map/Map3DView'));
const ProfileView = lazy(() => import('./components/profile/ProfileView'));
import {
  AccentColorId,
  AppMode,
  AppSettings,
  MapTileProvider,
  CursorPosition,
  Camera3DPosition,
  Bookmark,
  TrackRoute,
  RoutePoint,
  Terrain3DSettings,
  MapBoundsTarget,
  ThemeMode,
} from './types';
import { computeMeasurement, MeasurementResult } from './utils/measure/measureUtil';
import { clearDemCache, getElevationAt, setDemCacheMaxSize } from './utils/dem/demDecoder';
import { clearTileTextureCache } from './utils/map/tileTexture';
import { parseGPX, createTrackRoute, downloadRouteAsGPX, computeRouteBounds } from './utils/gpx/gpxParser';
import { isTauriEnvironment, openExternalUrl, saveBinaryFile } from './utils/file/saveFile';
import { createBackupZipArchive, parseBackupArchiveBytes } from './utils/file/dataBackup';
import {
  ACCENT_COLOR_PRESETS,
  DEFAULT_APP_SETTINGS,
  DEFAULT_TERRAIN_3D_SETTINGS,
  ENABLE_ACCENT_COLOR_PICKER,
  normalizeBookmarkCategory,
  ROUTE_COLOR_PRESETS,
} from './config/mapSettings';

const TERRAIN_3D_STORAGE_KEY = 'yamaview3d_terrain3DSettings';
const APP_SETTINGS_STORAGE_KEY = 'yamaview3d_appSettings';
const BOOKMARKS_STORAGE_KEY = 'yamaview3d_bookmarks';
const ROUTES_STORAGE_KEY = 'yamaview3d_routes';

const DEFAULT_BOOKMARKS: Bookmark[] = [
  {
    id: 'bm-1',
    name: '富士山 剣ヶ峰',
    lat: 35.3606,
    lng: 138.7274,
    elevation: 3776,
    category: 'peak',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'bm-2',
    name: '槍ヶ岳 山頂',
    lat: 36.342,
    lng: 137.6476,
    elevation: 3180,
    category: 'peak',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

/** 保存済み3D設定を読み込む。項目追加に備え既定値とマージする */
function loadTerrain3DSettings(): Terrain3DSettings {
  try {
    const saved = localStorage.getItem(TERRAIN_3D_STORAGE_KEY);
    if (saved) return { ...DEFAULT_TERRAIN_3D_SETTINGS, ...JSON.parse(saved) };
  } catch {
    // 破損した保存値は無視して既定値を用いる
  }
  return DEFAULT_TERRAIN_3D_SETTINGS;
}

/** 保存済みアプリ全体設定を読み込む */
function loadAppSettings(): AppSettings {
  try {
    const saved = localStorage.getItem(APP_SETTINGS_STORAGE_KEY);
    if (saved) return { ...DEFAULT_APP_SETTINGS, ...JSON.parse(saved) };
  } catch {
    // 破損した保存値は無視して既定値を用いる
  }
  return DEFAULT_APP_SETTINGS;
}

/** 保存済みブックマーク一覧を読み込む。初回起動時のみ初期サンプルを返す */
function loadBookmarks(): Bookmark[] {
  try {
    const saved = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.map((b: Bookmark) => ({
          ...b,
          category: normalizeBookmarkCategory(b.category),
        }));
      }
    }
  } catch {
    // 破損時は初期ブックマークへフォールバック
  }
  return DEFAULT_BOOKMARKS;
}

/** 保存済みルート一覧を読み込む */
function loadRoutes(): TrackRoute[] {
  try {
    const saved = localStorage.getItem(ROUTES_STORAGE_KEY);
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // 破損時は空配列へフォールバック
  }
  return [];
}

export const App: React.FC = () => {
  const [mode, setMode] = useState<AppMode>('2D');
  /** 断面図モード時に上部ペインへ表示するマップ種別（直前の 2D / 3D モードを引き継ぎ、断面図ヘッダーからも切替可能） */
  const [profileMapType, setProfileMapType] = useState<'2D' | '3D'>('2D');
  const [tileProvider, setTileProvider] = useState<MapTileProvider>(() => {
    const saved = localStorage.getItem('yamaview3d_tileProvider') as MapTileProvider | null;
    if (saved && ['gsi-std', 'gsi-pale', 'gsi-photo', 'osm', 'none'].includes(saved)) {
      return saved;
    }
    return 'gsi-std';
  });
  const [isSidePanelOpen, setIsSidePanelOpen] = useState<boolean>(true);
  const [isJumpModalOpen, setIsJumpModalOpen] = useState<boolean>(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);
  const [appSettings, setAppSettings] = useState<AppSettings>(loadAppSettings);
  const [previewTheme, setPreviewTheme] = useState<ThemeMode | null>(null);
  const [previewAccent, setPreviewAccent] = useState<AccentColorId | null>(null);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return true;
  });
  const [profileResolution, setProfileResolution] = useState<number>(() => {
    const saved = localStorage.getItem('yamaview3d_profileResolution');
    return saved ? parseInt(saved, 10) : 50;
  });
  const [cameraMode, setCameraMode] = useState<'FPV' | 'ORBIT'>(() => {
    const saved = localStorage.getItem('yamaview3d_cameraMode');
    return saved === 'FPV' || saved === 'ORBIT' ? saved : 'FPV';
  });
  const [elevationScale, setElevationScale] = useState<number>(() => {
    const saved = localStorage.getItem('yamaview3d_elevationScale');
    return saved ? parseFloat(saved) : 1.0;
  });
  const [showHillshade, setShowHillshade] = useState<boolean>(() => {
    const saved = localStorage.getItem('yamaview3d_showHillshade');
    return saved !== null ? saved === 'true' : false;
  });
  const [showElevationColor, setShowElevationColor] = useState<boolean>(() => {
    const saved = localStorage.getItem('yamaview3d_showElevationColor');
    return saved !== null ? saved === 'true' : false;
  });
  const [elevationColorConfigId, setElevationColorConfigId] = useState<string>(() => {
    return localStorage.getItem('yamaview3d_elevationColorConfigId') || 'default';
  });
  const [elevationColorOpacity, setElevationColorOpacity] = useState<number>(() => {
    const saved = localStorage.getItem('yamaview3d_elevationColorOpacity');
    const parsed = saved ? parseFloat(saved) : NaN;
    return Number.isFinite(parsed) ? Math.min(1, Math.max(0.1, parsed)) : 0.5;
  });
  const [show2DPeakLabels, setShow2DPeakLabels] = useState<boolean>(() => {
    const saved = localStorage.getItem('yamaview3d_show2DPeakLabels');
    return saved !== null ? saved === 'true' : false;
  });
  const [terrain3DSettings, setTerrain3DSettings] = useState<Terrain3DSettings>(loadTerrain3DSettings);
  const [aglCommand, setAglCommand] = useState<AglPresetCommand | null>(null);
  const aglSeqRef = useRef<number>(0);

  const handleSelectAglPreset = (agl: number) => {
    setAglCommand({ agl, seq: ++aglSeqRef.current });
  };

  const handleSaveTerrain3DSettings = (s: Terrain3DSettings) => {
    setTerrain3DSettings(s);
    localStorage.setItem(TERRAIN_3D_STORAGE_KEY, JSON.stringify(s));
  };
  const handleTileProviderChange = (nextTile: MapTileProvider) => {
    setTileProvider(nextTile);
    localStorage.setItem('yamaview3d_tileProvider', nextTile);
    // 背景なしを選択した際、色分け・陰影のどちらもオフであれば色分けを自動でオンにする
    if (nextTile === 'none' && !showElevationColor && !showHillshade) {
      setShowElevationColor(true);
      localStorage.setItem('yamaview3d_showElevationColor', 'true');
    }
  };
  const handleSaveElevationScale = (scale: number) => {
    setElevationScale(scale);
    localStorage.setItem('yamaview3d_elevationScale', String(scale));
  };
  const handleSaveAppSettings = (s: AppSettings) => {
    setAppSettings(s);
    setDemCacheMaxSize(s.demCacheMaxTiles);
    localStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(s));
  };

  useEffect(() => {
    setDemCacheMaxSize(appSettings.demCacheMaxTiles);
  }, [appSettings.demCacheMaxTiles]);

  // OSのカラースキーム設定（ダーク/ライト）変更をリアルタイム監視する
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      setSystemPrefersDark(e.matches);
    };
    setSystemPrefersDark(mql.matches);
    mql.addEventListener('change', handleChange);
    return () => mql.removeEventListener('change', handleChange);
  }, []);

  // 有効なテーマとアクセントカラー（プレビュー中 > 保存設定 > OS連動解決）をルート要素に反映する
  useEffect(() => {
    const activeMode: ThemeMode = previewTheme ?? appSettings.theme ?? 'system';
    const resolvedTheme: 'dark' | 'light' =
      activeMode === 'system' ? (systemPrefersDark ? 'dark' : 'light') : activeMode;
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedTheme);
    root.style.colorScheme = resolvedTheme;

    const activeAccentId: AccentColorId = ENABLE_ACCENT_COLOR_PICKER
      ? (previewAccent ?? appSettings.accentColor ?? 'teal')
      : 'teal';
    const preset =
      ACCENT_COLOR_PRESETS.find((p) => p.id === activeAccentId) ||
      ACCENT_COLOR_PRESETS.find((p) => p.id === 'teal') ||
      ACCENT_COLOR_PRESETS[0];
    const tokens = resolvedTheme === 'light' ? preset.light : preset.dark;

    root.style.setProperty('--accent-primary', tokens.primary);
    root.style.setProperty('--accent-on-primary', tokens.onPrimary);
    root.style.setProperty('--accent-hover', tokens.hover);
    root.style.setProperty('--accent-glow', tokens.glow);
    root.style.setProperty('--border-accent', tokens.borderAccent);
    root.style.setProperty('--accent-gradient-end', tokens.gradientEnd);
  }, [appSettings.theme, appSettings.accentColor, previewTheme, previewAccent, systemPrefersDark]);

  const [cursor, setCursor] = useState<CursorPosition | null>(null);
  const [targetLocation, setTargetLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [targetBounds, setTargetBounds] = useState<MapBoundsTarget | null>(null);
  const boundsSeqRef = useRef<number>(0);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [camera3D, setCamera3D] = useState<Camera3DPosition | null>(null);

  // Measure Modal State
  const [measureResult, setMeasureResult] = useState<MeasurementResult | null>(null);
  const [isMeasureModalOpen, setIsMeasureModalOpen] = useState<boolean>(false);

  // Bookmark Modal State & Persisted Data
  const [isBookmarkModalOpen, setIsBookmarkModalOpen] = useState<boolean>(false);
  const [bookmarkLocation, setBookmarkLocation] = useState<{
    lat: number;
    lng: number;
    elevation?: number | null;
  } | null>(null);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(loadBookmarks);
  const [activeBookmarkId, setActiveBookmarkId] = useState<string | null>(null);
  const [editingBookmark, setEditingBookmark] = useState<Bookmark | undefined>(undefined);

  // Route State & Persisted Data
  const [routes, setRoutes] = useState<TrackRoute[]>(loadRoutes);
  const [isCreatingRoute, setIsCreatingRoute] = useState<boolean>(false);
  const [initialDraftPoints, setInitialDraftPoints] = useState<RoutePoint[]>([]);
  const [activeRouteId, setActiveRouteId] = useState<string | null>(null);
  // ルート保存ダイアログ用ステート（新規作成完了時 / 継足し完了時 / 既存ルートの名前・色編集時）
  const [pendingRoutePoints, setPendingRoutePoints] = useState<RoutePoint[] | null>(null);
  const [editingGeometryRoute, setEditingGeometryRoute] = useState<TrackRoute | null>(null);
  const [editingMetaRoute, setEditingMetaRoute] = useState<TrackRoute | null>(null);

  // ブックマークとルートの変更を localStorage に自動保存する
  useEffect(() => {
    try {
      localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(bookmarks));
    } catch (e) {
      console.warn('Failed to persist bookmarks', e);
    }
  }, [bookmarks]);

  useEffect(() => {
    try {
      localStorage.setItem(ROUTES_STORAGE_KEY, JSON.stringify(routes));
    } catch (e) {
      console.warn('Failed to persist routes', e);
    }
  }, [routes]);

  // Keyboard shortcut Ctrl+F / Cmd+F for Jump Modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        setIsJumpModalOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Tauri環境で地図クレジット等の外部リンク (<a href="http...">) がクリックされた際、アプリ内画面遷移を防ぎOS標準ブラウザで開く
  useEffect(() => {
    if (!isTauriEnvironment()) return;
    const handleDocClick = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href)) {
        e.preventDefault();
        openExternalUrl(href);
      }
    };
    document.addEventListener('click', handleDocClick);
    return () => document.removeEventListener('click', handleDocClick);
  }, []);

  const handleExportBackup = async (): Promise<string | null> => {
    const zipBytes = await createBackupZipArchive({
      bookmarks,
      routes,
      appSettings,
      terrain3DSettings,
      profileResolution,
      tileProvider,
      visual2D: {
        showHillshade,
        showElevationColor,
        elevationColorConfigId,
        elevationColorOpacity,
        show2DPeakLabels,
      },
      camera3D: {
        cameraMode,
        elevationScale,
      },
    });
    const dateTag = new Date().toISOString().slice(0, 10);
    return saveBinaryFile({
      suggestedName: `yamaview3d-backup-${dateTag}.zip`,
      data: zipBytes,
      mimeType: 'application/zip',
      description: 'YamaView3D Backup Archive',
      extension: 'zip',
    });
  };

  const handleImportBackup = async (bytes: Uint8Array): Promise<void> => {
    const restored = await parseBackupArchiveBytes(bytes);
    setBookmarks(restored.bookmarks);
    setRoutes(restored.routes);
    setActiveBookmarkId(null);
    setActiveRouteId(restored.routes[0]?.id ?? null);
    handleSaveAppSettings(restored.appSettings);
    handleSaveTerrain3DSettings(restored.terrain3DSettings);
    if (restored.profileResolution !== undefined) {
      setProfileResolution(restored.profileResolution);
      localStorage.setItem('yamaview3d_profileResolution', String(restored.profileResolution));
    }
    if (restored.tileProvider !== undefined) {
      handleTileProviderChange(restored.tileProvider);
    }
    if (restored.visual2D) {
      if (typeof restored.visual2D.showHillshade === 'boolean') {
        setShowHillshade(restored.visual2D.showHillshade);
        localStorage.setItem('yamaview3d_showHillshade', String(restored.visual2D.showHillshade));
      }
      if (typeof restored.visual2D.showElevationColor === 'boolean') {
        setShowElevationColor(restored.visual2D.showElevationColor);
        localStorage.setItem(
          'yamaview3d_showElevationColor',
          String(restored.visual2D.showElevationColor)
        );
      }
      if (typeof restored.visual2D.elevationColorConfigId === 'string') {
        setElevationColorConfigId(restored.visual2D.elevationColorConfigId);
        localStorage.setItem(
          'yamaview3d_elevationColorConfigId',
          restored.visual2D.elevationColorConfigId
        );
      }
      if (typeof restored.visual2D.elevationColorOpacity === 'number') {
        setElevationColorOpacity(restored.visual2D.elevationColorOpacity);
        localStorage.setItem(
          'yamaview3d_elevationColorOpacity',
          String(restored.visual2D.elevationColorOpacity)
        );
      }
      if (typeof restored.visual2D.show2DPeakLabels === 'boolean') {
        setShow2DPeakLabels(restored.visual2D.show2DPeakLabels);
        localStorage.setItem(
          'yamaview3d_show2DPeakLabels',
          String(restored.visual2D.show2DPeakLabels)
        );
      }
    }
    if (restored.camera3D) {
      if (restored.camera3D.cameraMode === 'FPV' || restored.camera3D.cameraMode === 'ORBIT') {
        setCameraMode(restored.camera3D.cameraMode);
        localStorage.setItem('yamaview3d_cameraMode', restored.camera3D.cameraMode);
      }
      if (typeof restored.camera3D.elevationScale === 'number') {
        handleSaveElevationScale(restored.camera3D.elevationScale);
      }
    }
  };

  const handleResetAllData = () => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('yamaview3d_')) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch (e) {
      console.warn('Failed to clear localStorage keys', e);
    }

    clearDemCache();
    clearTileTextureCache();
    setDemCacheMaxSize(DEFAULT_APP_SETTINGS.demCacheMaxTiles);

    setBookmarks(DEFAULT_BOOKMARKS);
    setRoutes([]);
    setActiveBookmarkId(null);
    setActiveRouteId(null);
    setAppSettings(DEFAULT_APP_SETTINGS);
    setTerrain3DSettings(DEFAULT_TERRAIN_3D_SETTINGS);
    setProfileResolution(50);
    setTileProvider('gsi-std');
    setCameraMode('FPV');
    setElevationScale(1.0);
    setShowHillshade(false);
    setShowElevationColor(false);
    setElevationColorConfigId('default');
    setElevationColorOpacity(0.5);
    setShow2DPeakLabels(false);
    setPreviewTheme(null);
    setPreviewAccent(null);
    setTargetLocation({ lat: DEFAULT_BOOKMARKS[0].lat, lng: DEFAULT_BOOKMARKS[0].lng });
  };

  const handleOpenMeasureResult = async (startLat: number, startLng: number, endLat: number, endLng: number) => {
    const startElev = await getElevationAt(startLat, startLng);
    const endElev = await getElevationAt(endLat, endLng);

    const result = computeMeasurement(startLat, startLng, startElev, endLat, endLng, endElev);
    setMeasureResult(result);
    setIsMeasureModalOpen(true);
  };

  const handleOpenBookmarkModal = (lat: number, lng: number) => {
    setEditingBookmark(undefined);
    setBookmarkLocation({ lat, lng });
    setIsBookmarkModalOpen(true);
    getElevationAt(lat, lng).then((elev) => {
      setBookmarkLocation((prev) =>
        prev && prev.lat === lat && prev.lng === lng ? { ...prev, elevation: elev } : prev
      );
    });
  };

  const handleEditBookmark = (b: Bookmark) => {
    setEditingBookmark(b);
    setIsBookmarkModalOpen(true);
  };

  const handleSaveBookmark = (b: Bookmark) => {
    if (editingBookmark) {
      setBookmarks((prev) => prev.map((existing) => (existing.id === b.id ? b : existing)));
    } else {
      setBookmarks((prev) => [...prev, b]);
    }
    setEditingBookmark(undefined);
  };

  const handleStartRouteCreation = (startLat?: number, startLng?: number) => {
    setEditingGeometryRoute(null);
    if (startLat !== undefined && startLng !== undefined) {
      setInitialDraftPoints([{ lat: startLat, lng: startLng }]);
      getElevationAt(startLat, startLng).then((elev) => {
        if (elev !== null) {
          setInitialDraftPoints((prev) =>
            prev.length === 1 && prev[0].lat === startLat && prev[0].lng === startLng
              ? [{ lat: startLat, lng: startLng, elevation: elev }]
              : prev
          );
        }
      });
    } else {
      setInitialDraftPoints([]);
    }
    setIsCreatingRoute(true);
  };

  const handleCompleteRoute = (points: RoutePoint[]) => {
    setIsCreatingRoute(false);
    setPendingRoutePoints(points);

    // 標高未取得のポイントがあればバックグラウンドで補完する
    if (points.some((p) => p.elevation === undefined)) {
      Promise.all(
        points.map(async (p) => {
          if (p.elevation !== undefined) return p;
          const elev = await getElevationAt(p.lat, p.lng);
          return { ...p, elevation: elev ?? undefined };
        })
      ).then((enriched) => {
        setPendingRoutePoints((curr) => (curr ? enriched : null));
      });
    }
  };

  const handleConfirmSaveNewRoute = (name: string, color: string) => {
    if (!pendingRoutePoints) return;
    const built = createTrackRoute(name, pendingRoutePoints, color);
    const finalRoute: TrackRoute = editingGeometryRoute
      ? { ...built, id: editingGeometryRoute.id }
      : built;

    setPendingRoutePoints(null);
    setEditingGeometryRoute(null);

    setTimeout(() => {
      setRoutes((prev) => [...prev, finalRoute]);
      setActiveRouteId(finalRoute.id);
    }, 100);
  };

  const handleCancelNewRouteModal = () => {
    if (editingGeometryRoute) {
      const restored = editingGeometryRoute;
      setRoutes((prev) => [...prev, restored]);
      setActiveRouteId(restored.id);
    }
    setPendingRoutePoints(null);
    setEditingGeometryRoute(null);
  };

  const handleCancelRoute = () => {
    setIsCreatingRoute(false);
    if (editingGeometryRoute) {
      const restored = editingGeometryRoute;
      setTimeout(() => {
        setRoutes((prev) => [...prev, restored]);
        setActiveRouteId(restored.id);
      }, 100);
      setEditingGeometryRoute(null);
    }
  };

  const effectiveMapMode: '2D' | '3D' = mode === 'PROFILE' ? profileMapType : mode;

  const focusOnRoute = (route: TrackRoute) => {
    setActiveRouteId(route.id);
    const bounds = computeRouteBounds(route.points);
    if (!bounds) return;

    if (effectiveMapMode === '3D') {
      setTargetLocation({ lat: bounds.centerLat, lng: bounds.centerLng });
    } else {
      setTargetBounds({
        ...bounds,
        seq: ++boundsSeqRef.current,
      });
    }
  };

  const handleImportGPX = (content: string, fileName: string) => {
    const parsed = parseGPX(content, fileName);
    if (parsed) {
      setRoutes((prev) => [...prev, parsed]);
      focusOnRoute(parsed);
    }
  };

  const handleDeleteBookmark = (id: string) => {
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
    if (activeBookmarkId === id) setActiveBookmarkId(null);
  };

  const handleDeleteRoute = (id: string) => {
    setRoutes((prev) => prev.filter((r) => r.id !== id));
    if (activeRouteId === id) setActiveRouteId(null);
  };

  const handleConfirmEditRouteMeta = (name: string, color: string) => {
    if (!editingMetaRoute) return;
    setRoutes((prev) =>
      prev.map((r) => (r.id === editingMetaRoute.id ? { ...r, name, color } : r))
    );
    setEditingMetaRoute(null);
  };

  const handleEditRouteGeometry = (id: string) => {
    const targetRoute = routes.find((r) => r.id === id);
    if (targetRoute) {
      setEditingGeometryRoute(targetRoute);
      setInitialDraftPoints(targetRoute.points);
      setRoutes((prev) => prev.filter((r) => r.id !== id));
      if (activeRouteId === id) setActiveRouteId(null);
      setIsCreatingRoute(true);
    }
  };

  const handleProfileMapTypeChange = (nextType: '2D' | '3D') => {
    if (nextType === profileMapType) return;
    if (profileMapType === '2D' && nextType === '3D') {
      if (mapCenter) {
        setTargetLocation({ lat: mapCenter.lat, lng: mapCenter.lng });
      }
    } else if (profileMapType === '3D' && nextType === '2D') {
      if (camera3D) {
        setTargetLocation({ lat: camera3D.lat, lng: camera3D.lng });
      }
    }
    setProfileMapType(nextType);
  };

  const handleModeChange = (newMode: AppMode) => {
    const prevMap = effectiveMapMode;
    let nextMap: '2D' | '3D';

    if (newMode === 'PROFILE') {
      nextMap = mode === '3D' ? '3D' : mode === '2D' ? '2D' : profileMapType;
      setProfileMapType(nextMap);
      if (!activeRouteId && routes.length > 0) {
        setActiveRouteId(routes[0].id);
      }
      // 3D一人称視点から断面図（オービット固定）へ遷移した際、現在の3D視点座標をオービット中心に引き継ぐ
      if (mode === '3D' && cameraMode === 'FPV' && camera3D) {
        setTargetLocation({ lat: camera3D.lat, lng: camera3D.lng });
      }
    } else {
      nextMap = newMode;
    }

    if (prevMap === '2D' && nextMap === '3D') {
      if (mapCenter) {
        setTargetLocation({ lat: mapCenter.lat, lng: mapCenter.lng });
      }
    } else if (prevMap === '3D' && nextMap === '2D') {
      if (camera3D) {
        setTargetLocation({ lat: camera3D.lat, lng: camera3D.lng });
      }
    }
    setMode(newMode);
  };

  const nextDefaultRouteColor =
    ROUTE_COLOR_PRESETS[routes.length % ROUTE_COLOR_PRESETS.length].color;

  return (
    <div className="app-container">
      <Header
        mode={mode}
        onModeChange={handleModeChange}
        onOpenJumpModal={() => setIsJumpModalOpen(true)}
        onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
        isSidePanelOpen={isSidePanelOpen}
        onToggleSidePanel={() => setIsSidePanelOpen(!isSidePanelOpen)}
      />

      <main className="app-main">
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ flex: mode === 'PROFILE' ? 1 : '1 1 auto', position: 'relative', minHeight: 0 }}>
            {effectiveMapMode === '3D' ? (
              <Suspense
                fallback={
                  <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)', color: 'var(--text-muted)', fontSize: '13px' }}>
                    3Dビューアを読み込み中...
                  </div>
                }
              >
                <Map3DView
                  targetLocation={
                    targetLocation ||
                    mapCenter ||
                    (bookmarks.length > 0 ? { lat: bookmarks[0].lat, lng: bookmarks[0].lng } : null)
                  }
                  onCameraChange={setCamera3D}
                  elevationScale={elevationScale}
                  cameraMode={mode === 'PROFILE' ? 'ORBIT' : cameraMode}
                  onCameraModeChange={
                    mode === 'PROFILE'
                      ? undefined
                      : (m) => {
                          setCameraMode(m);
                          localStorage.setItem('yamaview3d_cameraMode', m);
                        }
                  }
                  settings={terrain3DSettings}
                  onFovChange={(fov) =>
                    handleSaveTerrain3DSettings({ ...terrain3DSettings, fov })
                  }
                  aglCommand={aglCommand}
                  elevationColorConfigId={elevationColorConfigId}
                  routes={routes}
                  activeRouteId={activeRouteId}
                  bookmarks={bookmarks}
                  activeBookmarkId={activeBookmarkId}
                  unitSystem={appSettings.unitSystem}
                />
              </Suspense>
            ) : (
              <MapView
                tileProvider={tileProvider}
                onCursorMove={setCursor}
                onCenterChange={setMapCenter}
                bookmarks={bookmarks}
                targetLocation={targetLocation}
                targetBounds={targetBounds}
                onOpenMeasureResult={handleOpenMeasureResult}
                onOpenBookmarkModal={handleOpenBookmarkModal}
                routes={routes}
                isCreatingRoute={isCreatingRoute}
                initialDraftPoints={initialDraftPoints}
                onStartRouteCreation={handleStartRouteCreation}
                onCompleteRoute={handleCompleteRoute}
                onCancelRoute={handleCancelRoute}
                activeRouteId={activeRouteId}
                activeBookmarkId={activeBookmarkId}
                showHillshade={showHillshade}
                showElevationColor={showElevationColor}
                elevationColorConfigId={elevationColorConfigId}
                elevationColorOpacity={elevationColorOpacity}
                showPeakLabels={show2DPeakLabels}
                unitSystem={appSettings.unitSystem}
              />
            )}
          </div>
          {mode === 'PROFILE' && (
            <div style={{ height: '300px', borderTop: '1px solid var(--border-color)' }}>
              <Suspense
                fallback={
                  <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                    断面図を読み込み中...
                  </div>
                }
              >
                <ProfileView
                  route={routes.find((r) => r.id === activeRouteId) || null}
                  resolution={profileResolution}
                  unitSystem={appSettings.unitSystem}
                  mapType={profileMapType}
                  onMapTypeChange={handleProfileMapTypeChange}
                />
              </Suspense>
            </div>
          )}
        </div>

        <SidePanel
          isOpen={isSidePanelOpen}
          mode={effectiveMapMode}
          currentTile={tileProvider}
          onTileChange={handleTileProviderChange}
          bookmarks={bookmarks}
          onSelectBookmark={(b) => {
            setTargetLocation({ lat: b.lat, lng: b.lng });
            setActiveBookmarkId(b.id);
          }}
          onDeleteBookmark={handleDeleteBookmark}
          onEditBookmark={handleEditBookmark}
          activeBookmarkId={activeBookmarkId}
          onReorderBookmarks={setBookmarks}
          routes={routes}
          onToggleRouteVisibility={(id) =>
            setRoutes((prev) => prev.map((r) => (r.id === id ? { ...r, visible: !r.visible } : r)))
          }
          onStartRouteCreation={handleStartRouteCreation}
          onImportGPX={handleImportGPX}
          onExportGPX={downloadRouteAsGPX}
          onDeleteRoute={handleDeleteRoute}
          onEditRouteMeta={(route) => setEditingMetaRoute(route)}
          onEditRouteGeometry={handleEditRouteGeometry}
          activeRouteId={activeRouteId}
          onSelectRoute={(id) => {
            const target = routes.find((r) => r.id === id);
            if (target) {
              focusOnRoute(target);
            } else {
              setActiveRouteId(id);
            }
          }}
          showHillshade={showHillshade}
          onSaveShowHillshade={(show) => {
            setShowHillshade(show);
            localStorage.setItem('yamaview3d_showHillshade', String(show));
          }}
          showElevationColor={showElevationColor}
          onSaveShowElevationColor={(show) => {
            setShowElevationColor(show);
            localStorage.setItem('yamaview3d_showElevationColor', String(show));
          }}
          elevationColorConfigId={elevationColorConfigId}
          onSaveElevationColorConfigId={(id) => {
            setElevationColorConfigId(id);
            localStorage.setItem('yamaview3d_elevationColorConfigId', id);
          }}
          elevationColorOpacity={elevationColorOpacity}
          onSaveElevationColorOpacity={(opacity) => {
            setElevationColorOpacity(opacity);
            localStorage.setItem('yamaview3d_elevationColorOpacity', String(opacity));
          }}
          show2DPeakLabels={show2DPeakLabels}
          onSaveShow2DPeakLabels={(show) => {
            setShow2DPeakLabels(show);
            localStorage.setItem('yamaview3d_show2DPeakLabels', String(show));
          }}
          terrain3DSettings={terrain3DSettings}
          onSaveTerrain3DSettings={handleSaveTerrain3DSettings}
          elevationScale={elevationScale}
          onSaveElevationScale={handleSaveElevationScale}
          onSelectAglPreset={handleSelectAglPreset}
          unitSystem={appSettings.unitSystem}
          coordFormat={appSettings.coordFormat}
        />
      </main>

      <StatusBar
        mode={effectiveMapMode}
        cursor={cursor}
        camera3d={camera3D}
        unitSystem={appSettings.unitSystem}
        coordFormat={appSettings.coordFormat}
      />

      <JumpModal
        isOpen={isJumpModalOpen}
        onClose={() => setIsJumpModalOpen(false)}
        onJump={(lat, lng) => setTargetLocation({ lat, lng })}
        bookmarks={bookmarks}
        coordFormat={appSettings.coordFormat}
        unitSystem={appSettings.unitSystem}
      />

      <MeasureModal
        isOpen={isMeasureModalOpen}
        onClose={() => setIsMeasureModalOpen(false)}
        result={measureResult}
        unitSystem={appSettings.unitSystem}
        coordFormat={appSettings.coordFormat}
      />

      <BookmarkModal
        isOpen={isBookmarkModalOpen}
        onClose={() => {
          setIsBookmarkModalOpen(false);
          setEditingBookmark(undefined);
        }}
        onSave={handleSaveBookmark}
        location={bookmarkLocation}
        initialData={editingBookmark}
        unitSystem={appSettings.unitSystem}
        coordFormat={appSettings.coordFormat}
      />

      <RouteSaveModal
        isOpen={pendingRoutePoints !== null}
        mode="create"
        defaultName={editingGeometryRoute ? editingGeometryRoute.name : `ルート ${routes.length + 1}`}
        defaultColor={editingGeometryRoute ? editingGeometryRoute.color : nextDefaultRouteColor}
        points={pendingRoutePoints || undefined}
        unitSystem={appSettings.unitSystem}
        onSave={handleConfirmSaveNewRoute}
        onCancel={handleCancelNewRouteModal}
      />

      <RouteSaveModal
        isOpen={editingMetaRoute !== null}
        mode="edit"
        defaultName={editingMetaRoute?.name || ''}
        defaultColor={editingMetaRoute?.color || '#38bdf8'}
        points={editingMetaRoute?.points}
        unitSystem={appSettings.unitSystem}
        onSave={handleConfirmEditRouteMeta}
        onCancel={() => setEditingMetaRoute(null)}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => {
          setPreviewTheme(null);
          setPreviewAccent(null);
          setIsSettingsModalOpen(false);
        }}
        settings={appSettings}
        onSaveSettings={handleSaveAppSettings}
        onPreviewTheme={setPreviewTheme}
        onPreviewAccent={setPreviewAccent}
        profileResolution={profileResolution}
        onSaveProfileResolution={(res) => {
          setProfileResolution(res);
          localStorage.setItem('yamaview3d_profileResolution', String(res));
        }}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onResetAllData={handleResetAllData}
      />
    </div>
  );
};

export default App;
