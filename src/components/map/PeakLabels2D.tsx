import React, { useEffect, useRef, useCallback } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { UnitSystem } from '../../types';
import { PeakInfo } from '../../data/japanMajorPeaks';
import {
  fetchOsmPeaksInBbox,
  getBuiltInPeaksInBbox,
  mergePeaksInBbox,
} from '../../utils/peaks/peakLoader';
import { formatElevation } from '../../utils/format/unitFormatter';

interface PeakLabels2DProps {
  mapRef: React.MutableRefObject<MapLibreMap | null>;
  isMapLoaded: boolean;
  visible: boolean;
  unitSystem?: UnitSystem;
}

interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function boxesOverlap(a: ScreenBox, b: ScreenBox, pad: number): boolean {
  return !(
    a.right + pad < b.left ||
    a.left - pad > b.right ||
    a.bottom + pad < b.top ||
    a.top - pad > b.bottom
  );
}

const PEAK_MARKER_COLOR = '#ff5722';
const PEAK_ELEV_TEXT_COLOR = '#ff8a65';
const HALO_DARK = 'rgba(15, 23, 42, 0.92)';

/**
 * 2D地図（MapLibre）上に山頂マーカー（▲）と山名・標高ラベルを高フレームレート描画するCanvasオーバーレイ。
 * スタイルの glyphs フォントURLに依存せず、写真・標準地図・背景なしモードのいずれでも鮮明に表示する。
 */
export const PeakLabels2D: React.FC<PeakLabels2DProps> = ({
  mapRef,
  isMapLoaded,
  visible,
  unitSystem = 'metric',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peaksRef = useRef<PeakInfo[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const fetchTimerRef = useRef<number | null>(null);
  const unitSystemRef = useRef<UnitSystem>(unitSystem);
  unitSystemRef.current = unitSystem;

  const draw = useCallback(() => {
    rafIdRef.current = null;
    const canvas = canvasRef.current;
    const map = mapRef.current;
    if (!canvas || !map || !visible) return;

    const container = map.getContainer();
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w <= 0 || h <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.floor(w * dpr);
    const targetH = Math.floor(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const peaks = peaksRef.current;
    if (peaks.length === 0) return;

    const zoom = map.getZoom();
    const currentUnit = unitSystemRef.current;

    interface ProjectedPeak {
      pk: PeakInfo;
      sx: number;
      sy: number;
      priority: number;
    }

    const candidates: ProjectedPeak[] = [];
    for (const pk of peaks) {
      // 広域ズーム時は主要峰のみを表示して地図の視認性を保つ
      if (zoom < 8 && !pk.prominent) continue;

      const pt = map.project([pk.lng, pk.lat]);
      if (pt.x < -80 || pt.x > w + 80 || pt.y < -30 || pt.y > h + 30) continue;

      const priority = (pk.prominent ? 2000 : 0) + (pk.elevation || 0);
      candidates.push({ pk, sx: pt.x, sy: pt.y, priority });
    }

    if (candidates.length === 0) return;
    candidates.sort((a, b) => b.priority - a.priority);

    const collisionPad = zoom >= 13.5 ? 2 : zoom >= 11 ? 5 : 8;
    const occupied: ScreenBox[] = [];
    ctx.textBaseline = 'middle';

    for (const { pk, sx, sy } of candidates) {
      const elevStr = pk.elevation > 0 ? formatElevation(pk.elevation, currentUnit) : '';

      ctx.font = '700 11.5px Inter, system-ui, -apple-system, sans-serif';
      const nameW = ctx.measureText(pk.name).width;
      ctx.font = '500 10px JetBrains Mono, monospace, sans-serif';
      const elevW = elevStr ? ctx.measureText(elevStr).width + 5 : 0;

      const padX = 7;
      const boxW = Math.ceil(nameW + elevW + padX * 2);
      const boxH = 20;

      // サミット記号の上側配置を優先し、重なる場合は下側配置を試行する
      const offsetsY = [-18, 18];
      let chosenBox: ScreenBox | null = null;

      for (const dy of offsetsY) {
        const left = Math.round(sx - boxW / 2);
        const top = Math.round(sy + dy - boxH / 2);
        if (left < 2 || left + boxW > w - 2 || top < 2 || top + boxH > h - 2) continue;

        const box: ScreenBox = { left, top, right: left + boxW, bottom: top + boxH };
        const hit = occupied.some((occ) => boxesOverlap(box, occ, collisionPad));
        if (!hit) {
          chosenBox = box;
          break;
        }
      }

      if (!chosenBox) continue;
      occupied.push(chosenBox);

      ctx.save();

      // 1. 山頂三角マーカー (▲)
      const triSize = 5.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy - triSize);
      ctx.lineTo(sx - triSize * 0.9, sy + triSize * 0.75);
      ctx.lineTo(sx + triSize * 0.9, sy + triSize * 0.75);
      ctx.closePath();
      ctx.fillStyle = PEAK_MARKER_COLOR;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = HALO_DARK;
      ctx.stroke();

      // 2. ラベルピル背景
      const { left, top, right, bottom } = chosenBox;
      const r = 4;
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

      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.fill();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(255, 87, 34, 0.70)';
      ctx.stroke();

      // 3. 山名・標高テキスト
      const cy = (top + bottom) / 2;
      ctx.font = '700 11.5px Inter, system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(pk.name, left + padX, cy);

      if (elevStr) {
        ctx.font = '500 10px JetBrains Mono, monospace, sans-serif';
        ctx.fillStyle = PEAK_ELEV_TEXT_COLOR;
        ctx.fillText(elevStr, left + padX + nameW + 5, cy + 0.5);
      }

      ctx.restore();
    }
  }, [mapRef, visible]);

  const scheduleDraw = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(draw);
  }, [draw]);

  // 単位系変更時に即時再描画
  useEffect(() => {
    if (visible && isMapLoaded) {
      scheduleDraw();
    }
  }, [unitSystem, visible, isMapLoaded, scheduleDraw]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoaded || !visible) return;

    let isCancelled = false;

    const updatePeaksForViewport = () => {
      if (isCancelled || !mapRef.current) return;
      const m = mapRef.current;
      const b = m.getBounds();
      const latPad = (b.getNorth() - b.getSouth()) * 0.15;
      const lngPad = (b.getEast() - b.getWest()) * 0.15;
      const south = b.getSouth() - latPad;
      const north = b.getNorth() + latPad;
      const west = b.getWest() - lngPad;
      const east = b.getEast() + lngPad;

      // 内蔵主要山岳データは即座に反映
      const builtIn = getBuiltInPeaksInBbox(south, west, north, east);
      peaksRef.current = mergePeaksInBbox(
        builtIn,
        peaksRef.current.filter(
          (p) =>
            p.id.startsWith('osm-') &&
            p.lat >= south &&
            p.lat <= north &&
            p.lng >= west &&
            p.lng <= east
        )
      );
      scheduleDraw();

      // ズーム9.5以上（地域〜山域スケール）では OSM から周辺の低山・ピークも動的補完する
      if (m.getZoom() >= 9.5 && north - south <= 1.15 && east - west <= 1.15) {
        if (fetchTimerRef.current) window.clearTimeout(fetchTimerRef.current);
        fetchTimerRef.current = window.setTimeout(() => {
          fetchOsmPeaksInBbox(south, west, north, east).then((osm) => {
            if (isCancelled) return;
            peaksRef.current = mergePeaksInBbox(builtIn, osm);
            scheduleDraw();
          });
        }, 220);
      }
    };

    updatePeaksForViewport();

    map.on('move', scheduleDraw);
    map.on('resize', scheduleDraw);
    map.on('moveend', updatePeaksForViewport);

    return () => {
      isCancelled = true;
      map.off('move', scheduleDraw);
      map.off('resize', scheduleDraw);
      map.off('moveend', updatePeaksForViewport);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (fetchTimerRef.current !== null) {
        window.clearTimeout(fetchTimerRef.current);
        fetchTimerRef.current = null;
      }
    };
  }, [mapRef, isMapLoaded, visible, scheduleDraw]);

  if (!visible) return null;

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 5,
      }}
    />
  );
};
