import React, { useEffect, useRef, useState, useCallback } from 'react';
import maplibregl, { Map as MapLibreMap } from 'maplibre-gl';
import { MapTileProvider, CursorPosition, Bookmark, TrackRoute, RoutePoint, MapBoundsTarget, UnitSystem } from '../../types';
import { ZoomSlider } from './ZoomSlider';
import { PeakLabels2D } from './PeakLabels2D';
import { getElevationAt } from '../../utils/dem/demDecoder';
import { calculateHorizontalDistance, interpolatePoints } from '../../utils/measure/measureUtil';
import { registerCustomProtocols } from '../../utils/dem/mapProtocols';
import { TILE_PROVIDERS } from '../../config/mapSettings';
import { Ruler, BookmarkPlus, Route as RouteIcon, Target, Check, X } from 'lucide-react';
import './MapView.css';

// 起動時にプロトコルを登録
registerCustomProtocols();

interface MapViewProps {
  tileProvider: MapTileProvider;
  onCursorMove: (pos: CursorPosition) => void;
  onCenterChange?: (center: { lat: number; lng: number }) => void;
  onSelectLocation?: (lat: number, lng: number) => void;
  bookmarks: Bookmark[];
  targetLocation?: { lat: number; lng: number } | null;
  targetBounds?: MapBoundsTarget | null;
  onOpenMeasureResult?: (startLat: number, startLng: number, endLat: number, endLng: number) => void;
  onOpenBookmarkModal?: (lat: number, lng: number) => void;
  routes: TrackRoute[];
  isCreatingRoute: boolean;
  initialDraftPoints?: RoutePoint[];
  onStartRouteCreation: (startLat?: number, startLng?: number) => void;
  onCompleteRoute: (points: RoutePoint[]) => void;
  onCancelRoute: () => void;
  activeRouteId?: string | null;
  activeBookmarkId?: string | null;
  showHillshade?: boolean;
  showElevationColor?: boolean;
  elevationColorConfigId?: string;
  elevationColorOpacity?: number;
  showPeakLabels?: boolean;
  unitSystem?: UnitSystem;
}

// タイル定義は 2D/3D で共用するため設定ファイルに集約している
const TILE_URLS = TILE_PROVIDERS;

export const MapView: React.FC<MapViewProps> = ({
  tileProvider,
  onCursorMove,
  onCenterChange,
  bookmarks,
  targetLocation,
  targetBounds,
  onOpenMeasureResult,
  onOpenBookmarkModal,
  routes,
  isCreatingRoute,
  initialDraftPoints,
  onStartRouteCreation,
  onCompleteRoute,
  onCancelRoute,
  activeRouteId,
  activeBookmarkId,
  showHillshade = false,
  showElevationColor = false,
  elevationColorConfigId = 'default',
  elevationColorOpacity = 0.5,
  showPeakLabels = false,
  unitSystem = 'metric',
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [zoom, setZoom] = useState<number>(12);
  const [isMapLoaded, setIsMapLoaded] = useState(false);

  // レースコンディション制御用 ID & フォールバック用キャッシュ
  const reqIdRef = useRef<number>(0);
  const lastFetchRef = useRef<number>(0);
  const lastElevRef = useRef<number | null>(null);

  // Measure State
  const [measureStart, setMeasureStart] = useState<{ lat: number; lng: number } | null>(null);

  // Draft Route Points (ルート作成モード中のノードリスト)
  const [draftPoints, setDraftPoints] = useState<RoutePoint[]>([]);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; lat: number; lng: number } | null>(null);

  // リアルタイム描画用の Refs
  const measureStartRef = useRef(measureStart);
  const isCreatingRouteRef = useRef(isCreatingRoute);
  const draftPointsRef = useRef(draftPoints);
  const currentMousePosRef = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (isCreatingRoute) {
      if (initialDraftPoints && initialDraftPoints.length > 0) {
        setDraftPoints(initialDraftPoints);
      } else {
        setDraftPoints([]);
      }
    } else {
      setDraftPoints([]);
    }
  }, [isCreatingRoute, initialDraftPoints]);

  useEffect(() => {
    measureStartRef.current = measureStart;
    isCreatingRouteRef.current = isCreatingRoute;
    draftPointsRef.current = draftPoints;
    // 状態が変わった時にも即座に再描画する
    updateInteractiveLayer(currentMousePosRef.current);
  }, [measureStart, isCreatingRoute, draftPoints]);

  const updateInteractiveLayer = useCallback((mousePos: { lat: number; lng: number } | null) => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    try {
      if (!map.getSource('interactive-source')) return;
    } catch (e) {
      return;
    }

    const features: GeoJSON.Feature[] = [];

    // 距離計測の描画
    if (measureStartRef.current && mousePos) {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [measureStartRef.current.lng, measureStartRef.current.lat],
            [mousePos.lng, mousePos.lat],
          ],
        },
        properties: {},
      });
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [measureStartRef.current.lng, measureStartRef.current.lat],
        },
        properties: {},
      });
    }

    // ルート作成の描画
    if (isCreatingRouteRef.current) {
      const coords = draftPointsRef.current.map((p) => [p.lng, p.lat]);
      if (mousePos) {
        coords.push([mousePos.lng, mousePos.lat]);
      }
      if (coords.length > 1) {
        features.push({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: coords,
          },
          properties: {},
        });
      }
      coords.forEach((c) => {
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: c },
          properties: {},
        });
      });
    }

    const source = map.getSource('interactive-source') as maplibregl.GeoJSONSource;
    if (source) {
      source.setData({
        type: 'FeatureCollection',
        features,
      });
    }
  }, []);

  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const initialSources: Record<string, maplibregl.SourceSpecification> = {};
    const initialLayers: maplibregl.LayerSpecification[] = [
      {
        id: 'bg-solid-layer',
        type: 'background',
        paint: {
          'background-color': '#dce7f2',
        },
      },
    ];

    if (tileProvider !== 'none') {
      const initialConfig = TILE_URLS[tileProvider];
      initialSources['base-raster'] = {
        type: 'raster',
        tiles: [initialConfig.url],
        tileSize: 256,
        attribution: initialConfig.attribution,
        maxzoom: initialConfig.maxZoom,
      };
      initialLayers.push({
        id: 'base-raster-layer',
        type: 'raster',
        source: 'base-raster',
        minzoom: 0,
        maxzoom: 22,
      });
    }

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: {
        version: 8,
        sources: initialSources,
        layers: initialLayers,
      },
      center: targetLocation ? [targetLocation.lng, targetLocation.lat] : [138.7274, 35.3606],
      zoom: 12,
      trackResize: false, // 暴走防止のためデフォルトのtrackResizeを無効化
      dragRotate: false,
      touchPitch: false,
    });

    mapRef.current = map;

    // 初回ロード完了時にマップサイズを確実化し、インタラクティブ用ソース/レイヤーを追加
    map.on('load', () => {
      map.resize();

      // Track Routes (登録済みルート) 用の単一ソースとレイヤー
      map.addSource('track-routes-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      // 選択中ルートの視認性を高める白縁ハロー（ルート本来の色は上書きせずそのまま表示する）
      map.addLayer({
        id: 'track-routes-casing',
        type: 'line',
        source: 'track-routes-source',
        filter: ['==', ['get', 'isActive'], true],
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#ffffff',
          'line-width': 8.5,
          'line-opacity': 0.85,
        },
      });

      map.addLayer({
        id: 'track-routes-line',
        type: 'line',
        source: 'track-routes-source',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['case', ['==', ['get', 'isActive'], true], 5.5, 4],
          'line-opacity': ['case', ['==', ['get', 'isActive'], true], 1, 0.85],
        },
      });

      map.addSource('interactive-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'interactive-line',
        type: 'line',
        source: 'interactive-source',
        paint: {
          'line-color': '#f59e0b', // warning (amber)
          'line-width': 3,
          'line-dasharray': [2, 2],
        },
      });

      map.addLayer({
        id: 'interactive-points',
        type: 'circle',
        source: 'interactive-source',
        paint: {
          'circle-radius': 5,
          'circle-color': '#f59e0b',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#fff',
        },
      });

      setIsMapLoaded(true);
    });

    // カスタム ResizeObserver で安全にリサイズを発火させ、リサイズ無限ループ暴走を防止
    let lastWidth = 0;
    let lastHeight = 0;
    let resizeTimeout: number | null = null;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === mapContainerRef.current) {
          const { width, height } = entry.contentRect;
          const w = Math.round(width);
          const h = Math.round(height);
          
          if (w > 0 && h > 0 && (w !== lastWidth || h !== lastHeight)) {
            lastWidth = w;
            lastHeight = h;
            
            if (resizeTimeout) window.clearTimeout(resizeTimeout);
            resizeTimeout = window.setTimeout(() => {
              if (mapRef.current) {
                mapRef.current.stop();
                mapRef.current.resize();
              }
            }, 100); // 100msデバウンスで無限ループとUIスレッドのブロックを防止
          }
        }
      }
    });

    resizeObserver.observe(mapContainerRef.current);

    map.on('mousemove', (e) => {
      const lat = e.lngLat.lat;
      const lng = e.lngLat.lng;
      
      // 動的描画を更新
      currentMousePosRef.current = { lat, lng };
      if (measureStartRef.current || isCreatingRouteRef.current) {
        updateInteractiveLayer(currentMousePosRef.current);
      }

      // 標高取得処理
      const currentReqId = ++reqIdRef.current;
      const now = Date.now();
      
      if (now - lastFetchRef.current > 80) {
        lastFetchRef.current = now;
        getElevationAt(lat, lng).then((elevation) => {
          if (currentReqId === reqIdRef.current) {
            if (elevation !== null) {
              lastElevRef.current = elevation;
            }
            // elevation が null の場合は、最後に取得成功した値をフォールバックとして渡す
            onCursorMove({ lng, lat, elevation: elevation ?? lastElevRef.current });
          }
        });
      } else {
        // デバウンス時は前回の標高をそのまま利用
        onCursorMove({ lng, lat, elevation: lastElevRef.current });
      }
    });

    map.on('mouseout', () => {
      currentMousePosRef.current = null;
      if (measureStartRef.current || isCreatingRouteRef.current) {
        updateInteractiveLayer(null);
      }
    });

    map.on('zoom', () => {
      setZoom(map.getZoom());
    });

    map.on('moveend', () => {
      const center = map.getCenter();
      if (onCenterChange) {
        onCenterChange({ lat: center.lat, lng: center.lng });
      }
    });

    map.on('contextmenu', (e) => {
      e.preventDefault();
      setContextMenu({
        x: e.point.x,
        y: e.point.y,
        lat: e.lngLat.lat,
        lng: e.lngLat.lng,
      });
    });

    return () => {
      resizeObserver.disconnect();
      if (resizeTimeout) window.clearTimeout(resizeTimeout);
      map.remove();
    };
  }, []);

  // Map Click Handling (計測・ルート作成ノード追加)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e: maplibregl.MapMouseEvent) => {
      setContextMenu(null);

      // 計測モード処理
      if (measureStart && onOpenMeasureResult) {
        onOpenMeasureResult(measureStart.lat, measureStart.lng, e.lngLat.lat, e.lngLat.lng);
        setMeasureStart(null);
        return;
      }

      // ルート作成モード処理 (左クリックでポイント追加)
      if (isCreatingRoute) {
        const lat = e.lngLat.lat;
        const lng = e.lngLat.lng;

        getElevationAt(lat, lng).then((elevation) => {
          setDraftPoints((prev) => [...prev, { lat, lng, elevation: elevation ?? undefined }]);
        });
      }
    };

    const handleDblClick = (e: maplibregl.MapMouseEvent) => {
      if (isCreatingRoute) {
        e.preventDefault();
        if (draftPoints.length >= 2) {
          onCompleteRoute(draftPoints);
          setDraftPoints([]);
        }
      }
    };

    map.on('click', handleClick);
    map.on('dblclick', handleDblClick);

    return () => {
      map.off('click', handleClick);
      map.off('dblclick', handleDblClick);
    };
  }, [measureStart, isCreatingRoute, draftPoints, onOpenMeasureResult, onCompleteRoute]);

  // 背景タイル・陰影・標高色分けの統合レイヤー管理
  // インラインスタイルを使用しているため、map.on('load') 完了後 (isMapLoaded === true) は
  // タイルダウンロード中でも addSource / addLayer が安全に実行可能である。
  // これにより map.isStyleLoaded() === false による起動直後の描画スキップ問題を根本解消する。
  const appliedTileProviderRef = useRef<MapTileProvider>(tileProvider);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoaded || !map.getStyle()) return;

    try {
      const topOverlayBeforeId = map.getLayer('track-routes-casing')
        ? 'track-routes-casing'
        : map.getLayer('track-routes-line')
          ? 'track-routes-line'
          : undefined;

      // 0. 背景色の調整（背景なし＋陰影のみの場合は白地図調、色分けありの場合は淡い水面色）
      if (map.getLayer('bg-solid-layer')) {
        const bgColor = tileProvider === 'none' && !showElevationColor ? '#f1f5f9' : '#dce7f2';
        map.setPaintProperty('bg-solid-layer', 'background-color', bgColor);
      }

      // 1. 背景地図タイルレイヤーの更新（変更時のみ再構築）
      if (tileProvider === 'none') {
        if (map.getLayer('base-raster-layer')) map.removeLayer('base-raster-layer');
        if (map.getSource('base-raster')) map.removeSource('base-raster');
        appliedTileProviderRef.current = 'none';
      } else if (appliedTileProviderRef.current !== tileProvider || !map.getLayer('base-raster-layer')) {
        const config = TILE_URLS[tileProvider];
        if (map.getLayer('base-raster-layer')) map.removeLayer('base-raster-layer');
        if (map.getSource('base-raster')) map.removeSource('base-raster');

        map.addSource('base-raster', {
          type: 'raster',
          tiles: [config.url],
          tileSize: 256,
          attribution: config.attribution,
          maxzoom: config.maxZoom,
        });

        // bg-solid-layer の直上（他すべてのオーバーレイの下）へ挿入する
        const layers = map.getStyle().layers || [];
        const afterBgLayer = layers.find((l) => l.id !== 'bg-solid-layer');
        map.addLayer(
          {
            id: 'base-raster-layer',
            type: 'raster',
            source: 'base-raster',
            minzoom: 0,
            maxzoom: 22,
          },
          afterBgLayer ? afterBgLayer.id : topOverlayBeforeId
        );
        appliedTileProviderRef.current = tileProvider;
      }

      // 2. 陰影起伏レイヤー (Hillshade)
      if (showHillshade) {
        if (!map.getSource('gsi-terrain-rgb-source')) {
          map.addSource('gsi-terrain-rgb-source', {
            type: 'raster-dem',
            tiles: ['gsi-terrain-rgb://{z}/{x}/{y}'],
            tileSize: 256,
            maxzoom: 14,
            encoding: 'mapbox',
          });
        }
        if (!map.getLayer('gsi-hillshade-layer')) {
          map.addLayer(
            {
              id: 'gsi-hillshade-layer',
              type: 'hillshade',
              source: 'gsi-terrain-rgb-source',
              paint: {
                'hillshade-exaggeration': 0.6,
                'hillshade-shadow-color': '#0f172a',
                'hillshade-highlight-color': '#ffffff',
                'hillshade-illumination-direction': 315,
              },
            },
            topOverlayBeforeId
          );
        }
      } else {
        if (map.getLayer('gsi-hillshade-layer')) map.removeLayer('gsi-hillshade-layer');
        if (map.getSource('gsi-terrain-rgb-source')) map.removeSource('gsi-terrain-rgb-source');
      }

      // 3. 標高色分けレイヤー (Elevation Color)
      const colorSourceId = `gsi-elevation-color-source-${elevationColorConfigId}`;
      const existingColorLayer = map.getLayer('gsi-elevation-color-layer') as { source?: string } | undefined;
      if (existingColorLayer && existingColorLayer.source && existingColorLayer.source !== colorSourceId) {
        const oldSource = existingColorLayer.source;
        map.removeLayer('gsi-elevation-color-layer');
        if (map.getSource(oldSource)) map.removeSource(oldSource);
      }

      const effectiveColorOpacity = tileProvider === 'none' ? 1.0 : elevationColorOpacity;

      if (showElevationColor) {
        if (!map.getSource(colorSourceId)) {
          map.addSource(colorSourceId, {
            type: 'raster',
            tiles: [`gsi-elevation-color://${elevationColorConfigId}/{z}/{x}/{y}`],
            tileSize: 256,
            maxzoom: 14,
          });
        }
        if (!map.getLayer('gsi-elevation-color-layer')) {
          map.addLayer(
            {
              id: 'gsi-elevation-color-layer',
              type: 'raster',
              source: colorSourceId,
              paint: {
                'raster-opacity': effectiveColorOpacity,
                'raster-resampling': 'linear',
              },
            },
            topOverlayBeforeId
          );
        } else {
          map.setPaintProperty('gsi-elevation-color-layer', 'raster-opacity', effectiveColorOpacity);
        }
      } else {
        if (map.getLayer('gsi-elevation-color-layer')) {
          const srcId = (map.getLayer('gsi-elevation-color-layer') as { source?: string })?.source;
          map.removeLayer('gsi-elevation-color-layer');
          if (srcId && map.getSource(srcId)) {
            map.removeSource(srcId);
          }
        }
      }

      // 4. レイヤー重なり順の確定制御:
      // - 背景地図あり: base-raster -> hillshade -> elevation-color(半透明) -> routes
      // - 背景地図なし: bg-solid -> elevation-color(不透明100%) -> hillshade(陰影重畳) -> routes
      const hasHillshade = Boolean(map.getLayer('gsi-hillshade-layer'));
      const hasElevColor = Boolean(map.getLayer('gsi-elevation-color-layer'));
      if (hasHillshade && hasElevColor) {
        if (tileProvider === 'none') {
          map.moveLayer('gsi-elevation-color-layer', 'gsi-hillshade-layer');
        } else {
          map.moveLayer('gsi-hillshade-layer', 'gsi-elevation-color-layer');
        }
      }
    } catch (e) {
      console.warn('Failed to update 2D visual layers', e);
    }
  }, [
    tileProvider,
    showHillshade,
    showElevationColor,
    elevationColorConfigId,
    elevationColorOpacity,
    isMapLoaded,
  ]);

  // Render Bookmark Markers safely
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    let markers: maplibregl.Marker[] = [];
    let isMounted = true;

    const addBookmarks = () => {
      if (!isMounted || !map.getStyle()) return;

      bookmarks.forEach((bm) => {
        const isActive = bm.id === activeBookmarkId;
        
        const el = document.createElement('div');
        el.className = 'bookmark-marker';
        el.style.width = isActive ? '18px' : '14px';
        el.style.height = isActive ? '18px' : '14px';
        el.style.borderRadius = '50%';
        el.style.backgroundColor = isActive ? '#fbbf24' : '#38bdf8';
        el.style.border = isActive ? '3px solid #ffffff' : '2px solid #ffffff';
        el.style.boxShadow = isActive ? '0 0 12px rgba(251,191,36,1)' : '0 0 8px rgba(56,189,248,0.8)';
        el.style.transition = 'all 0.2s ease-out';
        el.title = bm.name;
        if (isActive) {
          el.style.zIndex = '1';
        }

        try {
          const marker = new maplibregl.Marker({ element: el })
            .setLngLat([bm.lng, bm.lat])
            .addTo(map);
          markers.push(marker);
        } catch (e) {
          console.warn("Failed to add bookmark marker", e);
        }
      });
    };

    if (map.loaded() || map.isStyleLoaded()) {
      addBookmarks();
    } else {
      map.once('load', addBookmarks);
    }

    return () => {
      isMounted = false;
      markers.forEach((m) => m.remove());
      map.off('load', addBookmarks);
    };
  }, [bookmarks, activeBookmarkId]);

  // Render Profile Hover Marker (CustomEvent + DOM Marker 方式)
  // MapLibre のスタイルシステム (GeoJSON source/layer) を完全に迂回し、
  // DOM ベースの maplibregl.Marker を使用する。これにより:
  // - "There is no style added to the map" エラーの影響を受けない
  // - スタイルのロード状態に依存しない
  // - React の再レンダリングサイクルからも完全に独立
  useEffect(() => {
    let markerEl: HTMLDivElement | null = null;
    let marker: maplibregl.Marker | null = null;

    const handleProfileHover = (e: Event) => {
      // StrictMode 対策: クロージャではなく毎回 mapRef.current を参照する
      const map = mapRef.current;
      if (!map) return;

      const detail = (e as CustomEvent).detail as { lat: number; lng: number; elevation?: number } | null;

      if (detail) {
        if (!marker) {
          // DOM マーカー要素を生成（MapLibre のスタイルシステム不要）
          markerEl = document.createElement('div');
          markerEl.style.width = '16px';
          markerEl.style.height = '16px';
          markerEl.style.borderRadius = '50%';
          markerEl.style.backgroundColor = '#0ea5e9';
          markerEl.style.border = '2.5px solid #ffffff';
          markerEl.style.boxShadow = '0 0 12px rgba(14, 165, 233, 0.8)';
          markerEl.style.pointerEvents = 'none';

          marker = new maplibregl.Marker({ element: markerEl })
            .setLngLat([detail.lng, detail.lat])
            .addTo(map);
        } else {
          // 既存マーカーの座標を更新するのみ（DOM 再生成なし）
          marker.setLngLat([detail.lng, detail.lat]);
        }
      } else {
        // ホバー解除: マーカーを除去
        if (marker) {
          marker.remove();
          marker = null;
          markerEl = null;
        }
      }
    };

    window.addEventListener('profile-hover', handleProfileHover);

    return () => {
      window.removeEventListener('profile-hover', handleProfileHover);
      if (marker) {
        marker.remove();
        marker = null;
        markerEl = null;
      }
    };
  }, []);

  // 2Dマップ上のアクティブルートへのマウスホバーを検出し、断面図へ逆方向同期 ('map-route-hover') する
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoaded) return;

    const activeRoute = routes.find(
      (r) => r.id === activeRouteId && r.visible && r.points.length >= 2
    );
    if (!activeRoute) return;

    const dense = interpolatePoints(activeRoute.points, 35);
    const samples: { lat: number; lng: number; distanceKm: number; elevation?: number }[] = [];
    let cumM = 0;
    for (let i = 0; i < dense.length; i++) {
      const p = dense[i];
      if (i > 0) {
        cumM += calculateHorizontalDistance(dense[i - 1].lat, dense[i - 1].lng, p.lat, p.lng);
      }
      const elev =
        'elevation' in p && typeof (p as { elevation?: unknown }).elevation === 'number'
          ? (p as { elevation: number }).elevation
          : undefined;
      samples.push({ lat: p.lat, lng: p.lng, distanceKm: cumM / 1000, elevation: elev });
    }

    let snapMarker: maplibregl.Marker | null = null;
    let lastIdx = -1;
    const HIT_RADIUS_SQ = 22 * 22;

    const clearSnap = () => {
      if (snapMarker) {
        snapMarker.remove();
        snapMarker = null;
      }
      if (lastIdx !== -1) {
        lastIdx = -1;
        window.dispatchEvent(new CustomEvent('map-route-hover', { detail: null }));
      }
    };

    const handleMove = (e: maplibregl.MapMouseEvent) => {
      const currentMap = mapRef.current;
      if (!currentMap || measureStartRef.current || isCreatingRouteRef.current) {
        clearSnap();
        return;
      }

      let bestIdx = -1;
      let bestDistSq = HIT_RADIUS_SQ;
      for (let i = 0; i < samples.length; i++) {
        const pt = currentMap.project([samples[i].lng, samples[i].lat]);
        const dx = pt.x - e.point.x;
        const dy = pt.y - e.point.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }

      if (bestIdx !== -1) {
        const hit = samples[bestIdx];
        if (!snapMarker) {
          const el = document.createElement('div');
          el.style.width = '14px';
          el.style.height = '14px';
          el.style.borderRadius = '50%';
          el.style.backgroundColor = '#0ea5e9';
          el.style.border = '2.5px solid #ffffff';
          el.style.boxShadow = '0 0 10px rgba(14, 165, 233, 0.85)';
          el.style.pointerEvents = 'none';
          snapMarker = new maplibregl.Marker({ element: el })
            .setLngLat([hit.lng, hit.lat])
            .addTo(currentMap);
        } else {
          snapMarker.setLngLat([hit.lng, hit.lat]);
        }

        if (lastIdx !== bestIdx) {
          lastIdx = bestIdx;
          window.dispatchEvent(
            new CustomEvent('map-route-hover', {
              detail: {
                lat: hit.lat,
                lng: hit.lng,
                elevation: hit.elevation,
                distanceKm: hit.distanceKm,
              },
            })
          );
        }
      } else {
        clearSnap();
      }
    };

    map.on('mousemove', handleMove);
    map.on('mouseout', clearSnap);
    return () => {
      map.off('mousemove', handleMove);
      map.off('mouseout', clearSnap);
      clearSnap();
    };
  }, [routes, activeRouteId, isMapLoaded]);

  // Render Track Routes (Single Source Data-Driven Rendering)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoaded) return;

    try {
      const source = map.getSource('track-routes-source') as maplibregl.GeoJSONSource | undefined;
      if (!source) return;

      const features: GeoJSON.Feature[] = [];
      routes.forEach((r) => {
        if (r.visible && r.points.length >= 2) {
          features.push({
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: r.points.map((p) => [p.lng, p.lat]),
            },
            properties: {
              id: r.id,
              color: r.color || '#38bdf8',
              isActive: r.id === activeRouteId,
            },
          });
        }
      });

      const timer = window.setTimeout(() => {
        if (mapRef.current && mapRef.current.getSource('track-routes-source')) {
          source.setData({
            type: 'FeatureCollection',
            features,
          });
          mapRef.current.triggerRepaint();
        }
      }, 50);

      return () => window.clearTimeout(timer);
    } catch (e) {
      console.warn('Failed to update track routes source', e);
    }
  }, [routes, activeRouteId, isMapLoaded]);

  // Jump to Target Location (重複呼び出し防止)
  const prevTargetRef = useRef<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (targetLocation && mapRef.current) {
      if (
        !prevTargetRef.current ||
        prevTargetRef.current.lat !== targetLocation.lat ||
        prevTargetRef.current.lng !== targetLocation.lng
      ) {
        prevTargetRef.current = targetLocation;
        mapRef.current.stop();
        mapRef.current.flyTo({
          center: [targetLocation.lng, targetLocation.lat],
          zoom: Math.max(mapRef.current.getZoom(), 13),
          duration: 1200,
        });
      }
    }
  }, [targetLocation]);

  // Fit to Route Bounds (ルート選択・GPX読込時の該当エリア自動移動)
  const prevBoundsSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!targetBounds || !mapRef.current || !isMapLoaded) return;
    if (prevBoundsSeqRef.current === targetBounds.seq) return;

    prevBoundsSeqRef.current = targetBounds.seq;
    const map = mapRef.current;
    map.stop();

    const latSpan = Math.abs(targetBounds.maxLat - targetBounds.minLat);
    const lngSpan = Math.abs(targetBounds.maxLng - targetBounds.minLng);
    if (latSpan < 1e-5 && lngSpan < 1e-5) {
      map.flyTo({
        center: [targetBounds.centerLng, targetBounds.centerLat],
        zoom: Math.max(map.getZoom(), 14),
        duration: 1000,
      });
    } else {
      map.fitBounds(
        [
          [targetBounds.minLng, targetBounds.minLat],
          [targetBounds.maxLng, targetBounds.maxLat],
        ],
        {
          padding: 64,
          maxZoom: 15,
          duration: 1000,
        }
      );
    }
  }, [targetBounds, isMapLoaded]);

  const handleZoomChange = (newZoom: number) => {
    if (mapRef.current) {
      mapRef.current.setZoom(newZoom);
    }
  };

  return (
    <div className="map-view-container">
      <div ref={mapContainerRef} className="map-element" />

      {/* 2D山名ラベルオーバーレイ */}
      <PeakLabels2D
        mapRef={mapRef}
        isMapLoaded={isMapLoaded}
        visible={showPeakLabels}
        unitSystem={unitSystem}
      />

      {/* MapView 右辺垂直配置 ZoomSlider */}
      <ZoomSlider
        zoom={zoom}
        onZoomChange={handleZoomChange}
        onZoomIn={() => mapRef.current?.zoomIn()}
        onZoomOut={() => mapRef.current?.zoomOut()}
      />

      {/* ルート作成モード フローティングコントロール */}
      {isCreatingRoute && (
        <div
          className="glass-panel"
          style={{
            position: 'absolute',
            top: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 100,
            padding: '8px 16px',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            fontSize: '13px',
          }}
        >
          <span>📍 ルート作成中: 左クリックでポイント配置 ({draftPoints.length} 点)</span>
          <button
            className="btn"
            style={{ padding: '4px 10px', fontSize: '12px' }}
            disabled={draftPoints.length === 0}
            onClick={() => setDraftPoints((prev) => prev.slice(0, -1))}
          >
            ↩️ 1つ戻る
          </button>
          <button
            className="btn btn-primary"
            style={{ padding: '4px 10px', fontSize: '12px' }}
            disabled={draftPoints.length < 2}
            onClick={() => {
              onCompleteRoute(draftPoints);
              setDraftPoints([]);
            }}
          >
            <Check size={14} />
            <span>完了</span>
          </button>
          <button
            className="btn"
            style={{ padding: '4px 10px', fontSize: '12px' }}
            onClick={() => {
              onCancelRoute();
              setDraftPoints([]);
            }}
          >
            <X size={14} />
            <span>キャンセル</span>
          </button>
        </div>
      )}

      {/* Context Menu (右クリック) */}
      {contextMenu && (
        <div
          className="context-menu glass-panel"
          style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
        >
          <div
            className="context-menu-item"
            onClick={() => {
              setMeasureStart({ lat: contextMenu.lat, lng: contextMenu.lng });
              setContextMenu(null);
            }}
          >
            <Ruler size={15} />
            <span>ここから距離を計測</span>
          </div>
          <div
            className="context-menu-item"
            onClick={() => {
              if (onOpenBookmarkModal) {
                onOpenBookmarkModal(contextMenu.lat, contextMenu.lng);
              }
              setContextMenu(null);
            }}
          >
            <BookmarkPlus size={15} />
            <span>ブックマーク登録</span>
          </div>
          <div
            className="context-menu-item"
            onClick={() => {
              onStartRouteCreation(contextMenu.lat, contextMenu.lng);
              setContextMenu(null);
            }}
          >
            <RouteIcon size={15} />
            <span>ここからルート作成</span>
          </div>
          <div
            className="context-menu-item"
            onClick={() => {
              mapRef.current?.flyTo({ center: [contextMenu.lng, contextMenu.lat] });
              setContextMenu(null);
            }}
          >
            <Target size={15} />
            <span>画面中心にする</span>
          </div>
        </div>
      )}
    </div>
  );
};
