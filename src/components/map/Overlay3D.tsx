import React, { useMemo, useRef, useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { Bookmark, PeakLabelDensity, TrackRoute, UnitSystem } from '../../types';
import { WorldProjection } from '../../utils/dem/worldCoords';
import { HeightSampler } from './ChunkManager';
import { calculateHorizontalDistance, interpolatePoints } from '../../utils/measure/measureUtil';
import { PeakInfo } from '../../data/japanMajorPeaks';
import { isOccludedByTerrain } from '../../utils/peaks/peakOcclusion';
import { formatDistance, formatElevation } from '../../utils/format/unitFormatter';

/** 原点から描画対象とする最大範囲（ワールド座標 m） */
const MAX_OVERLAY_WORLD_DIST = 55000;
/** ルートを地形面に沿わせるための細分化間隔 (m) */
const ROUTE_DRAPE_STEP_M = 45;
/** ルートを地表メッシュよりわずかに浮かせて Z-fighting を防ぐオフセット (m) */
const ROUTE_HEIGHT_OFFSET_M = 8;
/** 3Dルートへのマウスホバー吸着判定半径 (px) */
const ROUTE_HOVER_HIT_RADIUS_PX = 28;

/** 山名引き出し線のカラー（空色・雪面・森林のいずれにも埋もれない高彩度オレンジレッド＋濃紺縁取り） */
const PEAK_LINE_COLOR = '#ff5722';
const PEAK_ACCENT_TEXT = '#ff8a65';
const BOOKMARK_LINE_COLOR = '#facc15';
const SYNC_MARKER_COLOR = '#0ea5e9';
const SYNC_ACCENT_TEXT = '#7dd3fc';
const LINE_HALO_COLOR = 'rgba(15, 23, 42, 0.92)';

interface RouteHoverDetail {
  lat: number;
  lng: number;
  elevation?: number;
  distanceKm?: number;
}

interface ActiveRouteSample3D {
  lat: number;
  lng: number;
  distanceKm: number;
  rawElev: number;
  x: number;
  y: number;
  z: number;
}

export interface Overlay3DSceneProps {
  routes: TrackRoute[];
  activeRouteId?: string | null;
  bookmarks: Bookmark[];
  activeBookmarkId?: string | null;
  peaks: PeakInfo[];
  showOverlays: boolean;
  showPeakLabels: boolean;
  peakLabelRangeKm: number;
  peakLabelDensity: PeakLabelDensity;
  projection: WorldProjection;
  elevationScale: number;
  heightSamplerRef: React.MutableRefObject<HeightSampler | null>;
  terrainVersion: number;
  hudCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  unitSystem: UnitSystem;
}

interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function boxesOverlap(a: ScreenBox, b: ScreenBox, pad: number = 4): boolean {
  return !(
    a.right + pad < b.left ||
    a.left - pad > b.right ||
    a.bottom + pad < b.top ||
    a.top - pad > b.bottom
  );
}

/**
 * 3D空間上のルートポリライン・ブックマークピン・断面図双方向同期マーカー、および
 * AR山ナビ風の山名・地点ラベルHUDを描画する。
 */
export const Overlay3DScene: React.FC<Overlay3DSceneProps> = ({
  routes,
  activeRouteId,
  bookmarks,
  activeBookmarkId,
  peaks,
  showOverlays,
  showPeakLabels,
  peakLabelRangeKm,
  peakLabelDensity = 'medium',
  projection,
  elevationScale,
  heightSamplerRef,
  terrainVersion,
  hudCanvasRef,
  unitSystem,
}) => {
  const { camera, size, gl } = useThree();
  const projVecRef = useRef(new THREE.Vector3());

  // 断面図 ➔ 3D のホバー座標（React再レンダリングを避けるため ref で管理）
  const profileHoverRef = useRef<RouteHoverDetail | null>(null);
  // 3Dルート ➔ 断面図 のホバー座標
  const local3DHoverRef = useRef<RouteHoverDetail | null>(null);
  const mouseScreenRef = useRef<{ x: number; y: number } | null>(null);
  const lastDispatchedIdxRef = useRef<number>(-1);

  // 3D空間内の同期ビーコンメッシュ参照
  const beaconGroupRef = useRef<THREE.Group>(null);
  const beaconSphereRef = useRef<THREE.Mesh>(null);
  const beaconRingRef = useRef<THREE.Mesh>(null);
  const beaconPillarRef = useRef<THREE.Mesh>(null);

  // 断面図からの 'profile-hover' イベント購読
  useEffect(() => {
    const handleProfileHover = (e: Event) => {
      const detail = (e as CustomEvent<RouteHoverDetail | null>).detail;
      profileHoverRef.current = detail || null;
    };
    window.addEventListener('profile-hover', handleProfileHover);
    return () => {
      window.removeEventListener('profile-hover', handleProfileHover);
    };
  }, []);

  // 3Dキャンバス上のポインタ移動を監視し、ドラッグ中でない場合のカーソル位置を記録
  useEffect(() => {
    const dom = gl.domElement;

    const clearLocalHover = () => {
      mouseScreenRef.current = null;
      if (local3DHoverRef.current !== null || lastDispatchedIdxRef.current !== -1) {
        local3DHoverRef.current = null;
        lastDispatchedIdxRef.current = -1;
        window.dispatchEvent(new CustomEvent('map-route-hover', { detail: null }));
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.buttons !== 0) {
        clearLocalHover();
        return;
      }
      const rect = dom.getBoundingClientRect();
      mouseScreenRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    };

    const handlePointerDown = () => {
      clearLocalHover();
    };

    const handlePointerLeave = () => {
      clearLocalHover();
    };

    dom.addEventListener('pointermove', handlePointerMove);
    dom.addEventListener('pointerdown', handlePointerDown);
    dom.addEventListener('pointerleave', handlePointerLeave);
    return () => {
      dom.removeEventListener('pointermove', handlePointerMove);
      dom.removeEventListener('pointerdown', handlePointerDown);
      dom.removeEventListener('pointerleave', handlePointerLeave);
      clearLocalHover();
    };
  }, [gl.domElement]);

  // 1. 可視ルートの3D頂点列、およびアクティブルートの距離付きサンプル列を生成
  const { routeMeshes, activeRouteSamples } = useMemo(() => {
    const sampler = heightSamplerRef.current;
    const offsetWorld = ROUTE_HEIGHT_OFFSET_M * elevationScale;
    const meshes: {
      id: string;
      pts: [number, number, number][];
      color: string;
      lineWidth: number;
    }[] = [];
    const activeSamples: ActiveRouteSample3D[] = [];

    if (!showOverlays) {
      return { routeMeshes: meshes, activeRouteSamples: activeSamples };
    }

    for (const route of routes) {
      if (!route.visible || route.points.length < 2) continue;

      const isActive = route.id === activeRouteId;
      const densePoints = interpolatePoints(route.points, ROUTE_DRAPE_STEP_M);
      const pts: [number, number, number][] = [];
      let fallbackElev = route.points[0]?.elevation ?? 0;
      let cumDistM = 0;

      for (let i = 0; i < densePoints.length; i++) {
        const p = densePoints[i];
        if (i > 0) {
          const prev = densePoints[i - 1];
          cumDistM += calculateHorizontalDistance(prev.lat, prev.lng, p.lat, p.lng);
        }

        const { x, z } = projection.latLngToWorld(p.lat, p.lng);
        if (Math.hypot(x, z) > MAX_OVERLAY_WORLD_DIST) continue;

        if ('elevation' in p && typeof (p as { elevation?: unknown }).elevation === 'number') {
          fallbackElev = (p as { elevation: number }).elevation;
        }

        const sampledY = sampler ? sampler(x, z) : null;
        const rawElev = sampledY !== null ? sampledY / elevationScale : fallbackElev;
        const y = (sampledY !== null ? sampledY : fallbackElev * elevationScale) + offsetWorld;
        pts.push([x, y, z]);

        if (isActive) {
          activeSamples.push({
            lat: p.lat,
            lng: p.lng,
            distanceKm: cumDistM / 1000,
            rawElev,
            x,
            y,
            z,
          });
        }
      }

      if (pts.length >= 2) {
        meshes.push({
          id: route.id,
          pts,
          color: route.color || '#38bdf8',
          lineWidth: isActive ? 5.0 : 3.0,
        });
      }
    }

    return { routeMeshes: meshes, activeRouteSamples: activeSamples };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes, activeRouteId, showOverlays, projection, elevationScale, terrainVersion]);

  // 2. ブックマークのワールドXZ座標を事前計算
  const projectedBookmarks = useMemo(() => {
    if (!showOverlays) return [];
    return bookmarks
      .map((bm) => {
        const { x, z } = projection.latLngToWorld(bm.lat, bm.lng);
        return { bm, x, z };
      })
      .filter((item) => Math.hypot(item.x, item.z) <= MAX_OVERLAY_WORLD_DIST);
  }, [bookmarks, showOverlays, projection]);

  // 3. 山名ピークのワールドXZ座標を事前計算
  const projectedPeaks = useMemo(() => {
    if (!showPeakLabels) return [];
    const maxWorldDist = (peakLabelRangeKm + 15) * 1000;
    return peaks
      .map((pk) => {
        const { x, z } = projection.latLngToWorld(pk.lat, pk.lng);
        return { pk, x, z };
      })
      .filter((item) => Math.hypot(item.x, item.z) <= maxWorldDist);
  }, [peaks, showPeakLabels, peakLabelRangeKm, projection]);

  // HUDキャンバスの物理ピクセルサイズをビューポートに同期
  useEffect(() => {
    const canvas = hudCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(size.width * dpr));
    canvas.height = Math.max(1, Math.floor(size.height * dpr));
  }, [size.width, size.height, hudCanvasRef]);

  useFrame((state) => {
    const canvas = hudCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = size.width;
    const h = size.height;
    const sampler = heightSamplerRef.current;
    const v = projVecRef.current;

    // ------------------------------------------------------------------
    // Step A: 3Dビュー上のマウスホバーからアクティブルート上の最近傍点を検出し断面図へ通知
    // ------------------------------------------------------------------
    const mouse = mouseScreenRef.current;
    if (mouse && showOverlays && activeRouteSamples.length > 0) {
      let bestIdx = -1;
      let bestDistSq = ROUTE_HOVER_HIT_RADIUS_PX * ROUTE_HOVER_HIT_RADIUS_PX;

      for (let i = 0; i < activeRouteSamples.length; i++) {
        const s = activeRouteSamples[i];
        v.set(s.x, s.y, s.z).project(camera);
        if (v.z < -1 || v.z > 1) continue;
        const sx = (v.x * 0.5 + 0.5) * w;
        const sy = (-v.y * 0.5 + 0.5) * h;
        const dx = sx - mouse.x;
        const dy = sy - mouse.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }

      if (bestIdx !== -1) {
        const hit = activeRouteSamples[bestIdx];
        // 稜線の裏側に隠れているルート点には反応しない
        const occluded = isOccludedByTerrain(
          camera.position.x,
          camera.position.y,
          camera.position.z,
          hit.x,
          hit.y + 2 * elevationScale,
          hit.z,
          sampler,
          elevationScale
        );
        if (!occluded) {
          local3DHoverRef.current = {
            lat: hit.lat,
            lng: hit.lng,
            elevation: hit.rawElev,
            distanceKm: hit.distanceKm,
          };
          if (lastDispatchedIdxRef.current !== bestIdx) {
            lastDispatchedIdxRef.current = bestIdx;
            window.dispatchEvent(
              new CustomEvent('map-route-hover', {
                detail: local3DHoverRef.current,
              })
            );
          }
        } else if (local3DHoverRef.current !== null) {
          local3DHoverRef.current = null;
          lastDispatchedIdxRef.current = -1;
          window.dispatchEvent(new CustomEvent('map-route-hover', { detail: null }));
        }
      } else if (local3DHoverRef.current !== null) {
        local3DHoverRef.current = null;
        lastDispatchedIdxRef.current = -1;
        window.dispatchEvent(new CustomEvent('map-route-hover', { detail: null }));
      }
    } else if (!mouse && local3DHoverRef.current !== null) {
      local3DHoverRef.current = null;
      lastDispatchedIdxRef.current = -1;
    }

    // ------------------------------------------------------------------
    // Step B: 同期ホバー位置（断面図ホバー or 3Dルートホバー）の3Dビーコン更新
    // ------------------------------------------------------------------
    const activeSyncHover = profileHoverRef.current || local3DHoverRef.current;
    let syncScreenLabel: {
      sx: number;
      sy: number;
      title: string;
      subText: string;
    } | null = null;

    if (activeSyncHover && beaconGroupRef.current) {
      const { x: hx, z: hz } = projection.latLngToWorld(activeSyncHover.lat, activeSyncHover.lng);
      if (Math.hypot(hx, hz) <= MAX_OVERLAY_WORLD_DIST) {
        const sampledY = sampler ? sampler(hx, hz) : null;
        const rawElev =
          sampledY !== null
            ? sampledY / elevationScale
            : (activeSyncHover.elevation ?? 0);
        const hy =
          (sampledY !== null ? sampledY : rawElev * elevationScale) +
          ROUTE_HEIGHT_OFFSET_M * elevationScale;

        beaconGroupRef.current.visible = true;
        beaconGroupRef.current.position.set(hx, hy, hz);

        // カメラ距離に応じてビーコンサイズを適度にスケールさせ、遠距離・近距離どちらでも視認可能にする
        const camDist = camera.position.distanceTo(beaconGroupRef.current.position);
        const pulse = 1 + 0.15 * Math.sin(state.clock.elapsedTime * 6);
        const radiusScale = Math.max(5, Math.min(75, camDist * 0.008));

        if (beaconSphereRef.current) {
          beaconSphereRef.current.scale.setScalar(radiusScale * pulse);
        }
        if (beaconRingRef.current) {
          beaconRingRef.current.scale.setScalar(radiusScale * (1.5 + 0.25 * Math.sin(state.clock.elapsedTime * 6)));
        }
        if (beaconPillarRef.current) {
          const pillarH = radiusScale * 5;
          beaconPillarRef.current.scale.set(Math.max(1.5, radiusScale * 0.18), pillarH, Math.max(1.5, radiusScale * 0.18));
          beaconPillarRef.current.position.y = pillarH * 0.5;
        }

        // HUD上にも同期位置の情報ピルを投影
        v.set(hx, hy, hz).project(camera);
        if (v.z >= -1 && v.z <= 1) {
          const sx = (v.x * 0.5 + 0.5) * w;
          const sy = (-v.y * 0.5 + 0.5) * h;
          if (sx >= -30 && sx <= w + 30 && sy >= -20 && sy <= h + 30) {
            const distPart =
              typeof activeSyncHover.distanceKm === 'number'
                ? formatDistance(activeSyncHover.distanceKm * 1000, unitSystem)
                : '地点';
            syncScreenLabel = {
              sx,
              sy,
              title: `📍 ${distPart}`,
              subText: formatElevation(rawElev, unitSystem),
            };
          }
        }
      } else {
        beaconGroupRef.current.visible = false;
      }
    } else if (beaconGroupRef.current) {
      beaconGroupRef.current.visible = false;
    }

    // ------------------------------------------------------------------
    // Step C: 2D HUD キャンバスの描画（同期ラベル・保存地点・山座同定ラベル）
    // ------------------------------------------------------------------
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!showOverlays && !showPeakLabels && !syncScreenLabel) return;

    interface CandidateLabel {
      kind: 'sync' | 'bookmark' | 'peak';
      id: string;
      title: string;
      subText: string;
      sx: number;
      sy: number;
      priority: number;
      prominent?: boolean;
      rawElev: number;
      isActive?: boolean;
    }

    const syncCandidates: CandidateLabel[] = [];
    const bookmarkCandidates: CandidateLabel[] = [];
    const peakCandidates: CandidateLabel[] = [];

    if (syncScreenLabel) {
      syncCandidates.push({
        kind: 'sync',
        id: '__sync_hover__',
        title: syncScreenLabel.title,
        subText: syncScreenLabel.subText,
        sx: syncScreenLabel.sx,
        sy: syncScreenLabel.sy,
        priority: 1_000_000,
        rawElev: 0,
        isActive: true,
      });
    }

    // A. ブックマーク候補の収集
    if (showOverlays) {
      for (const { bm, x, z } of projectedBookmarks) {
        const sampledY = sampler ? sampler(x, z) : null;
        if (sampledY === null) continue;
        const rawElev = bm.elevation ?? Math.round(sampledY / elevationScale);
        const worldY = sampledY;

        v.set(x, worldY + 4 * elevationScale, z);
        const dist = camera.position.distanceTo(v);
        v.project(camera);
        if (v.z < -1 || v.z > 1) continue;

        const sx = (v.x * 0.5 + 0.5) * w;
        const sy = (-v.y * 0.5 + 0.5) * h;
        if (sx < -40 || sx > w + 40 || sy < -20 || sy > h + 40) continue;

        if (
          isOccludedByTerrain(
            camera.position.x,
            camera.position.y,
            camera.position.z,
            x,
            worldY + 2 * elevationScale,
            z,
            sampler,
            elevationScale
          )
        ) {
          continue;
        }

        const isActive = bm.id === activeBookmarkId;
        bookmarkCandidates.push({
          kind: 'bookmark',
          id: bm.id,
          title: bm.name,
          subText: rawElev > 0 ? formatElevation(rawElev, unitSystem) : '',
          sx,
          sy,
          priority: 100000 + (isActive ? 50000 : 0) - dist,
          rawElev,
          isActive,
        });
      }
    }

    // B. 山座同定ピーク候補の収集
    if (showPeakLabels) {
      const maxDistM = peakLabelRangeKm * 1000;
      for (const { pk, x, z } of projectedPeaks) {
        const horizDist = Math.hypot(x - camera.position.x, z - camera.position.z);
        if (horizDist > maxDistM || horizDist < 20) continue;

        const sampledY = sampler ? sampler(x, z) : null;
        // チャンク未ロード領域は遮蔽判定が不完全になるため、地形メッシュ読込完了後に描画する
        if (sampledY === null) continue;

        const rawElev =
          pk.elevation > 0
            ? pk.elevation
            : Math.round(sampledY / elevationScale);
        // 描画される3Dメッシュ表面と完全に同一のY座標を用いることで、幾何学的な遮蔽判定と画面表示を一致させる
        const worldY = sampledY;

        v.set(x, worldY + 1.5 * elevationScale, z);
        v.project(camera);
        if (v.z < -1 || v.z > 1) continue;

        const sx = (v.x * 0.5 + 0.5) * w;
        const sy = (-v.y * 0.5 + 0.5) * h;
        if (sx < 8 || sx > w - 8 || sy < 18 || sy > h - 8) continue;

        if (
          isOccludedByTerrain(
            camera.position.x,
            camera.position.y,
            camera.position.z,
            x,
            worldY + 1.5 * elevationScale,
            z,
            sampler,
            elevationScale
          )
        ) {
          continue;
        }

        const prominenceBonus = pk.prominent ? 1800 : 0;
        const priority = prominenceBonus + rawElev - (horizDist / 1000) * 35;

        peakCandidates.push({
          kind: 'peak',
          id: pk.id,
          title: pk.name,
          subText: rawElev > 0 ? formatElevation(rawElev, unitSystem) : '',
          sx,
          sy,
          priority,
          prominent: pk.prominent,
          rawElev,
        });
      }
    }

    let filteredPeaks = peakCandidates;
    if (peakLabelDensity === 'low' && peakCandidates.length > 0) {
      const majorOnly = peakCandidates.filter((p) => p.prominent || p.rawElev >= 1800);
      if (majorOnly.length >= 3) {
        filteredPeaks = majorOnly;
      } else {
        filteredPeaks = [...peakCandidates].sort((a, b) => b.priority - a.priority).slice(0, 8);
      }
    }

    const candidates = [...syncCandidates, ...bookmarkCandidates, ...filteredPeaks];
    if (candidates.length === 0) return;

    candidates.sort((a, b) => b.priority - a.priority);

    const isAllMode = peakLabelDensity === 'all';
    const maxLabels = peakLabelDensity === 'low' ? 15 : peakLabelDensity === 'medium' ? 40 : Infinity;
    const collisionPad = peakLabelDensity === 'low' ? 10 : peakLabelDensity === 'medium' ? 5 : 2;
    const stemHeights =
      peakLabelDensity === 'low'
        ? [36]
        : peakLabelDensity === 'medium'
          ? [34, 64]
          : [26, 50, 74, 98, 122];

    interface PlacedLabel {
      candidate: CandidateLabel;
      box: ScreenBox;
      titleW: number;
    }

    const occupied: ScreenBox[] = [];
    const placed: PlacedLabel[] = [];
    let peakCount = 0;

    for (const c of candidates) {
      if (c.kind === 'peak' && peakCount >= maxLabels) continue;

      ctx.font = '700 12px Inter, system-ui, -apple-system, sans-serif';
      const titleW = ctx.measureText(c.title).width;
      ctx.font = '500 10px JetBrains Mono, monospace, sans-serif';
      const subW = c.subText ? ctx.measureText(c.subText).width + 6 : 0;

      const padX = 8;
      const boxW = Math.ceil(titleW + subW + padX * 2);
      const boxH = 22;

      const candidateStems = c.kind === 'sync' ? [44] : stemHeights;
      let chosenBox: ScreenBox | null = null;
      let leastOverlaps = Infinity;
      let fallbackBox: ScreenBox | null = null;

      for (const stemH of candidateStems) {
        const boxLeft = Math.round(Math.max(4, Math.min(w - boxW - 4, c.sx - boxW / 2)));
        const boxBottom = Math.round(c.sy - stemH);
        const boxTop = boxBottom - boxH;
        if (boxTop < 4 && !isAllMode && c.kind !== 'sync') continue;
        const clampedTop = Math.max(4, boxTop);
        const clampedBottom = clampedTop + boxH;

        const candidateBox: ScreenBox = {
          left: boxLeft,
          top: clampedTop,
          right: boxLeft + boxW,
          bottom: clampedBottom,
        };

        if (c.kind === 'sync') {
          chosenBox = candidateBox;
          break;
        }

        let overlapCount = 0;
        for (const occ of occupied) {
          if (boxesOverlap(candidateBox, occ, collisionPad)) {
            overlapCount++;
            if (!isAllMode) break;
          }
        }

        if (overlapCount === 0) {
          chosenBox = candidateBox;
          break;
        }
        if (overlapCount < leastOverlaps) {
          leastOverlaps = overlapCount;
          fallbackBox = candidateBox;
        }
      }

      if (!chosenBox && isAllMode) {
        chosenBox = fallbackBox;
      }

      if (!chosenBox) continue;
      occupied.push(chosenBox);
      placed.push({ candidate: c, box: chosenBox, titleW });
      if (c.kind === 'peak') peakCount++;
    }

    ctx.textBaseline = 'middle';
    const padX = 8;

    for (let i = placed.length - 1; i >= 0; i--) {
      const { candidate: c, box: chosenBox, titleW } = placed[i];
      const lineColor =
        c.kind === 'sync'
          ? SYNC_MARKER_COLOR
          : c.kind === 'bookmark'
            ? BOOKMARK_LINE_COLOR
            : PEAK_LINE_COLOR;
      const subTextColor =
        c.kind === 'sync'
          ? SYNC_ACCENT_TEXT
          : c.kind === 'bookmark'
            ? BOOKMARK_LINE_COLOR
            : PEAK_ACCENT_TEXT;

      ctx.save();

      // 1. 垂直引き出し線（濃紺アウトライン＋高彩度カラーの2重線）
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(c.sx, c.sy);
      ctx.lineTo(c.sx, chosenBox.bottom);
      ctx.strokeStyle = LINE_HALO_COLOR;
      ctx.lineWidth = c.kind === 'sync' ? 4.2 : 3.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(c.sx, c.sy);
      ctx.lineTo(c.sx, chosenBox.bottom);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = c.kind === 'sync' ? 2.4 : 2.0;
      ctx.stroke();

      // 2. 地表ターゲットドット
      ctx.beginPath();
      ctx.arc(
        c.sx,
        c.sy,
        c.kind === 'sync' ? 5.0 : c.kind === 'bookmark' ? 4.0 : 3.2,
        0,
        Math.PI * 2
      );
      ctx.fillStyle = lineColor;
      ctx.fill();
      ctx.lineWidth = c.kind === 'sync' ? 2.0 : 1.6;
      ctx.strokeStyle = c.kind === 'sync' ? '#ffffff' : LINE_HALO_COLOR;
      ctx.stroke();

      // 3. ラベル背景ピル
      const r = 4;
      const { left, top, right, bottom } = chosenBox;
      ctx.beginPath();
      ctx.moveTo(left + r, top);
      ctx.lineTo(right - r, top);
      ctx.quadraticCurveTo(right, top, right, top + r);
      ctx.lineTo(right, bottom - r);
      ctx.quadraticCurveTo(right, bottom, right - r, bottom);
      ctx.lineTo(left + r, bottom);
      ctx.quadraticCurveTo(left, bottom, left, bottom - r);
      ctx.lineTo(left, top + r);
      ctx.quadraticCurveTo(left, top, left + r, top);
      ctx.closePath();

      ctx.fillStyle =
        c.kind === 'sync'
          ? 'rgba(8, 47, 73, 0.94)'
          : c.kind === 'bookmark'
            ? 'rgba(30, 27, 18, 0.90)'
            : 'rgba(15, 23, 42, 0.88)';
      ctx.fill();
      ctx.lineWidth = c.kind === 'sync' ? 1.8 : c.isActive ? 1.8 : 1.2;
      ctx.strokeStyle =
        c.kind === 'sync'
          ? '#38bdf8'
          : c.kind === 'bookmark'
            ? 'rgba(250, 204, 21, 0.85)'
            : 'rgba(255, 87, 34, 0.72)';
      ctx.stroke();

      // 4. テキスト
      const centerY = (top + bottom) / 2;
      ctx.font = '700 12px Inter, system-ui, -apple-system, sans-serif';
      ctx.fillStyle =
        c.kind === 'sync' ? '#ffffff' : c.kind === 'bookmark' ? '#fef08a' : '#f8fafc';
      ctx.fillText(c.title, left + padX, centerY);

      if (c.subText) {
        ctx.font = '500 10px JetBrains Mono, monospace, sans-serif';
        ctx.fillStyle = subTextColor;
        ctx.fillText(c.subText, left + padX + titleW + 6, centerY + 0.5);
      }

      ctx.restore();
    }
  });

  return (
    <group>
      {routeMeshes.map((rm) => (
        <Line
          key={rm.id}
          points={rm.pts}
          color={rm.color}
          lineWidth={rm.lineWidth}
        />
      ))}

      {/* 断面図・ルートホバー双方向同期用の3D立体ビーコンマーカー */}
      <group ref={beaconGroupRef} visible={false}>
        <mesh ref={beaconSphereRef}>
          <sphereGeometry args={[1, 16, 16]} />
          <meshBasicMaterial color="#0ea5e9" />
        </mesh>
        <mesh ref={beaconRingRef} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.75, 1.0, 24]} />
          <meshBasicMaterial color="#7dd3fc" transparent opacity={0.85} side={THREE.DoubleSide} />
        </mesh>
        <mesh ref={beaconPillarRef}>
          <cylinderGeometry args={[0.35, 1.0, 1, 12]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.45} />
        </mesh>
      </group>
    </group>
  );
};
