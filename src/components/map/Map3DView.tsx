import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Sky } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { Eye, Orbit } from 'lucide-react';
import { Bookmark, Camera3DPosition, Terrain3DSettings, TrackRoute, UnitSystem } from '../../types';
import { getElevationAt } from '../../utils/dem/demDecoder';
import { createWorldProjection, WorldProjection } from '../../utils/dem/worldCoords';
import { ChunkManager, HeightSampler } from './ChunkManager';
import { Overlay3DScene } from './Overlay3D';
import { PeakInfo } from '../../data/japanMajorPeaks';
import { fetchOsmPeaksAround, getBuiltInNearbyPeaks, mergeAndFilterPeaks } from '../../utils/peaks/peakLoader';
import { DEFAULT_TERRAIN_3D_SETTINGS } from '../../config/mapSettings';

export interface AglPresetCommand {
  agl: number;
  seq: number;
}

interface Map3DViewProps {
  targetLocation: { lat: number; lng: number } | null;
  onCameraChange?: (cam: Camera3DPosition) => void;
  elevationScale?: number;
  cameraMode?: 'FPV' | 'ORBIT';
  onCameraModeChange?: (mode: 'FPV' | 'ORBIT') => void;
  /** 地形表面・ライティング・フォグ等の描画設定 */
  settings?: Terrain3DSettings;
  onFovChange?: (fov: number) => void;
  aglCommand?: AglPresetCommand | null;
  /** 標高色分けプロファイル（2Dと共用） */
  elevationColorConfigId?: string;
  routes?: TrackRoute[];
  activeRouteId?: string | null;
  bookmarks?: Bookmark[];
  activeBookmarkId?: string | null;
  unitSystem?: UnitSystem;
}

/** フォグの色（地平線付近の空色に合わせる） */
const FOG_COLOR = '#c9d6e3';
/** fogLevel(0-100) → FogExp2 密度の係数。100 で約 5km 先が霞む */
const FOG_DENSITY_PER_LEVEL = 2e-6;

/**
 * 太陽の方位角・仰角からワールド座標系の単位方向ベクトルを求める。
 * ワールド座標は +X=東, +Y=上, +Z=南。方位角は北=0° 時計回り。
 */
function sunDirection(azimuthDeg: number, altitudeDeg: number): THREE.Vector3 {
  const az = (azimuthDeg * Math.PI) / 180;
  const alt = (altitudeDeg * Math.PI) / 180;
  return new THREE.Vector3(
    Math.sin(az) * Math.cos(alt),
    Math.sin(alt),
    -Math.cos(az) * Math.cos(alt),
  );
}

/**
 * カメラのワールド視線ベクトルから地理方位角（北=0° 時計回り, 0〜360）と仰角（-90〜+90）を算出する。
 */
function computeCameraAngles(
  camera: THREE.Camera,
  dirOut: THREE.Vector3,
  fallbackYawRad: number = 0,
): { azimuth: number; pitch: number } {
  camera.getWorldDirection(dirOut);
  const horiz = Math.hypot(dirOut.x, dirOut.z);
  const azimuth =
    horiz > 1e-4
      ? (((Math.atan2(dirOut.x, -dirOut.z) * 180) / Math.PI) + 360) % 360
      : (((-fallbackYawRad * 180) / Math.PI) % 360 + 360) % 360;
  const pitch = (Math.asin(Math.max(-1, Math.min(1, dirOut.y))) * 180) / Math.PI;
  return { azimuth, pitch };
}

/** カメラが地表から保つ最小クリアランス（実メートル換算） */
const MIN_CAMERA_CLEARANCE_M = 8;
/** 注視点の移動がこの距離(m)を超えたらタイルのLODを再選択する */
const FOCUS_UPDATE_DISTANCE = 300;
/** 注視点の地表追従の平滑化係数（フレームごと） */
const TARGET_FOLLOW_RATE = 0.2;

const OrbitCameraController: React.FC<{ 
  onCameraChange?: (cam: Camera3DPosition) => void;
  onFocusChange: (lat: number, lng: number) => void;
  projection: WorldProjection;
  centerElevation: number;
  elevationScale: number;
  heightSamplerRef: React.MutableRefObject<HeightSampler | null>;
  fov: number;
  aglCommand?: AglPresetCommand | null;
}> = ({
  onCameraChange,
  onFocusChange,
  projection,
  centerElevation,
  elevationScale,
  heightSamplerRef,
  fov,
  aglCommand,
}) => {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const lastUpdate = useRef(0);
  const lookDirRef = useRef(new THREE.Vector3());
  const lastFocusRef = useRef<{ x: number; z: number } | null>(null);
  const appliedAglSeqRef = useRef<number>(0);

  // FOV 変更を反映
  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera && camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }, [camera, fov]);

  // 初期化／ジャンプ時: 注視点を原点の地表に置き、カメラをその斜め上空に配置する。
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const groundY = centerElevation * elevationScale;
    controls.target.set(0, groundY, 0);
    camera.position.set(0, groundY + 800, 1500);
    controls.update();
    lastFocusRef.current = { x: 0, z: 0 };
    // elevationScale 変更時は地表追従で自然に調整されるため、リセット対象に含めない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projection, centerElevation, camera]);

  // 対地高度（AGL）プリセット適用
  useEffect(() => {
    if (!aglCommand || aglCommand.seq === appliedAglSeqRef.current) return;
    appliedAglSeqRef.current = aglCommand.seq;
    const controls = controlsRef.current;
    const sampler = heightSamplerRef.current;
    const camGround = sampler ? sampler(camera.position.x, camera.position.z) : null;
    const baseGroundY = camGround !== null ? camGround : centerElevation * elevationScale;
    camera.position.y = baseGroundY + Math.max(MIN_CAMERA_CLEARANCE_M, aglCommand.agl) * elevationScale;
    if (controls) controls.update();
    lastUpdate.current = 0; // 次フレームで即座にステータスバーを更新
  }, [aglCommand, camera, centerElevation, elevationScale, heightSamplerRef]);

  useFrame((state) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const sampler = heightSamplerRef.current;

    // 1. 注視点を地表に追従させる（カメラも同量だけ上下させ、見た目の距離感を維持する）
    const targetGround = sampler ? sampler(controls.target.x, controls.target.z) : null;
    if (targetGround !== null) {
      const dy = (targetGround - controls.target.y) * TARGET_FOLLOW_RATE;
      if (Math.abs(dy) > 0.01) {
        controls.target.y += dy;
        camera.position.y += dy;
      }
    }

    // 2. カメラが地表下に潜らないよう制約する
    const minClearanceWorld = MIN_CAMERA_CLEARANCE_M * elevationScale;
    const cameraGround = sampler ? sampler(camera.position.x, camera.position.z) : null;
    if (cameraGround !== null && camera.position.y < cameraGround + minClearanceWorld) {
      camera.position.y = cameraGround + minClearanceWorld;
    }

    // 3. 注視点が一定距離移動したら、その位置を基準にタイルを再選択させる
    const last = lastFocusRef.current;
    if (!last || Math.hypot(controls.target.x - last.x, controls.target.z - last.z) > FOCUS_UPDATE_DISTANCE) {
      lastFocusRef.current = { x: controls.target.x, z: controls.target.z };
      const { lat, lng } = projection.worldToLatLng(controls.target.x, controls.target.z);
      onFocusChange(lat, lng);
    }

    // 4. ステータスバー更新（視点=カメラ位置。海抜標高はカメラ直下の地表標高）
    if (onCameraChange && state.clock.elapsedTime - lastUpdate.current > 0.25) {
      lastUpdate.current = state.clock.elapsedTime;
      
      const { azimuth, pitch } = computeCameraAngles(camera, lookDirRef.current);
      const camLatLng = projection.worldToLatLng(camera.position.x, camera.position.z);
      const groundElevation = cameraGround !== null ? cameraGround / elevationScale : centerElevation;
      const realCameraAltitude = camera.position.y / elevationScale;
      const agl = Math.max(0, Math.round(realCameraAltitude - groundElevation));

      const currentFov = (camera as THREE.PerspectiveCamera).fov || fov;

      onCameraChange({
        lng: camLatLng.lng,
        lat: camLatLng.lat,
        altitude: Math.round(groundElevation),
        agl: agl,
        azimuth,
        pitch,
        fov: currentFov,
      });
    }
  });

  return (
    <OrbitControls 
      ref={controlsRef}
      makeDefault
      screenSpacePanning={false}
      maxPolarAngle={Math.PI / 2 - 0.05} 
      minDistance={10} 
      maxDistance={12000} 
    />
  );
};

const FPVCameraController: React.FC<{ 
  onCameraChange?: (cam: Camera3DPosition) => void;
  onFocusChange: (lat: number, lng: number) => void;
  projection: WorldProjection;
  centerElevation: number;
  elevationScale: number;
  heightSamplerRef: React.MutableRefObject<HeightSampler | null>;
  fov: number;
  onFovChange?: (fov: number) => void;
  aglCommand?: AglPresetCommand | null;
}> = ({
  onCameraChange,
  onFocusChange,
  projection,
  centerElevation,
  elevationScale,
  heightSamplerRef,
  fov,
  onFovChange,
  aglCommand,
}) => {
  const { camera, gl } = useThree();
  const lastUpdate = useRef(0);
  const lookDirRef = useRef(new THREE.Vector3());

  // 対地高度 (AGL: 実メートル) を elevationScale と独立して保持する。
  // これにより、標高強調スライダー変更時にもカメラの対地高度がリセットされず維持される。
  const aglRef = useRef<number>(100);
  const posXZRef = useRef<{ x: number; z: number }>({ x: 0, z: 0 });
  const lastFocusRef = useRef<{ x: number; z: number }>({ x: 0, z: 0 });
  const fovRef = useRef<number>(fov);
  const pitchRef = useRef<number>(0);
  const yawRef = useRef<number>(0);
  const appliedAglSeqRef = useRef<number>(0);

  const isDragging = useRef(false);
  const dragButtonRef = useRef<number>(0);
  const previousMousePosition = useRef({ x: 0, y: 0 });
  const pressedKeysRef = useRef<Set<string>>(new Set());

  // 外部からの FOV スライダー変更を同期
  useEffect(() => {
    fovRef.current = fov;
  }, [fov]);

  // 新しいターゲット座標へジャンプした時のみ水平オフセットを原点に戻す（elevationScale変更ではリセットしない）
  useEffect(() => {
    posXZRef.current = { x: 0, z: 0 };
    lastFocusRef.current = { x: 0, z: 0 };
    lastUpdate.current = 0;
  }, [projection]);

  // 対地高度（AGL）プリセット適用
  useEffect(() => {
    if (!aglCommand || aglCommand.seq === appliedAglSeqRef.current) return;
    appliedAglSeqRef.current = aglCommand.seq;
    aglRef.current = Math.max(2, aglCommand.agl);
    lastUpdate.current = 0;
  }, [aglCommand]);

  // マウス・ポインタおよびキーボード飛行操作
  useEffect(() => {
    const canvas = gl.domElement;

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handlePointerDown = (e: PointerEvent) => {
      isDragging.current = true;
      dragButtonRef.current = e.button;
      previousMousePosition.current = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!isDragging.current) return;
      const deltaX = e.clientX - previousMousePosition.current.x;
      const deltaY = e.clientY - previousMousePosition.current.y;
      previousMousePosition.current = { x: e.clientX, y: e.clientY };

      if (dragButtonRef.current === 2 || dragButtonRef.current === 1) {
        // 右ドラッグ / 中ドラッグ: カメラの向きに応じた水平パン移動（ドローン水平移動）
        const panScale = Math.max(0.6, aglRef.current * 0.005);
        const forwardX = -Math.sin(yawRef.current);
        const forwardZ = -Math.cos(yawRef.current);
        const rightX = Math.cos(yawRef.current);
        const rightZ = -Math.sin(yawRef.current);

        posXZRef.current.x += (-deltaX * rightX + deltaY * forwardX) * panScale;
        posXZRef.current.z += (-deltaX * rightZ + deltaY * forwardZ) * panScale;
      } else {
        // 左ドラッグ: 首振り回転
        yawRef.current -= deltaX * 0.005;
        pitchRef.current -= deltaY * 0.005;
        pitchRef.current = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitchRef.current));
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      isDragging.current = false;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey) {
        const nextFov = Math.round(Math.max(20, Math.min(100, fovRef.current + e.deltaY * 0.05)));
        fovRef.current = nextFov;
        if (onFovChange) onFovChange(nextFov);
      } else {
        const stepScale = Math.max(0.5, aglRef.current * 0.004);
        aglRef.current = Math.max(2, aglRef.current - e.deltaY * stepScale);
      }
      lastUpdate.current = 0;
    };

    const isEditableElement = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const FLIGHT_KEYS = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'PageUp', 'PageDown', 'ShiftLeft', 'ShiftRight',
    ]);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (FLIGHT_KEYS.has(e.code)) {
        if (e.code.startsWith('Arrow') || e.code === 'PageUp' || e.code === 'PageDown') {
          e.preventDefault();
        }
        pressedKeysRef.current.add(e.code);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      pressedKeysRef.current.delete(e.code);
    };

    const handleWindowBlur = () => {
      pressedKeysRef.current.clear();
    };

    canvas.addEventListener('contextmenu', handleContextMenu);
    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      canvas.removeEventListener('contextmenu', handleContextMenu);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [gl.domElement, onFovChange]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const keys = pressedKeysRef.current;

    // キーボード入力によるドローン水平飛行・昇降
    if (keys.size > 0) {
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3.0 : 1.0;
      const horizSpeed = Math.max(80, Math.min(1200, aglRef.current * 1.2)) * boost;
      const vertSpeed = Math.max(30, Math.min(400, aglRef.current * 0.6)) * boost;

      let moveForward = 0;
      let moveRight = 0;
      let moveUp = 0;

      if (keys.has('KeyW') || keys.has('ArrowUp')) moveForward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) moveForward -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) moveRight += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) moveRight -= 1;
      if (keys.has('KeyE') || keys.has('PageUp')) moveUp += 1;
      if (keys.has('KeyQ') || keys.has('PageDown')) moveUp -= 1;

      if (moveForward !== 0 || moveRight !== 0) {
        const len = Math.hypot(moveForward, moveRight);
        const nf = moveForward / len;
        const nr = moveRight / len;
        const forwardX = -Math.sin(yawRef.current);
        const forwardZ = -Math.cos(yawRef.current);
        const rightX = Math.cos(yawRef.current);
        const rightZ = -Math.sin(yawRef.current);

        posXZRef.current.x += (forwardX * nf + rightX * nr) * horizSpeed * dt;
        posXZRef.current.z += (forwardZ * nf + rightZ * nr) * horizSpeed * dt;
      }

      if (moveUp !== 0) {
        aglRef.current = Math.max(2, aglRef.current + moveUp * vertSpeed * dt);
      }
    }

    const posX = posXZRef.current.x;
    const posZ = posXZRef.current.z;
    const sampler = heightSamplerRef.current;
    const sampledGroundWorld = sampler ? sampler(posX, posZ) : null;
    const groundElevation =
      sampledGroundWorld !== null ? sampledGroundWorld / elevationScale : centerElevation;
    const worldY = (groundElevation + aglRef.current) * elevationScale;

    camera.position.set(posX, worldY, posZ);
    camera.rotation.set(pitchRef.current, yawRef.current, 0, 'YXZ');

    if (camera instanceof THREE.PerspectiveCamera) {
      if (camera.fov !== fovRef.current) {
        camera.fov = fovRef.current;
        camera.updateProjectionMatrix();
      }
    }

    // 一定距離飛行したらチャンクLODの中心を追従更新する
    if (Math.hypot(posX - lastFocusRef.current.x, posZ - lastFocusRef.current.z) > FOCUS_UPDATE_DISTANCE) {
      lastFocusRef.current = { x: posX, z: posZ };
      const { lat, lng } = projection.worldToLatLng(posX, posZ);
      onFocusChange(lat, lng);
    }

    if (onCameraChange && state.clock.elapsedTime - lastUpdate.current > 0.25) {
      lastUpdate.current = state.clock.elapsedTime;
      const camLatLng = projection.worldToLatLng(posX, posZ);
      const { azimuth, pitch } = computeCameraAngles(camera, lookDirRef.current, yawRef.current);

      onCameraChange({
        lng: camLatLng.lng,
        lat: camLatLng.lat,
        altitude: Math.round(groundElevation),
        agl: Math.max(0, Math.round(aglRef.current)),
        azimuth,
        pitch,
        fov: fovRef.current,
      });
    }
  });

  return null;
};

export const Map3DView: React.FC<Map3DViewProps> = ({ 
  targetLocation, 
  onCameraChange, 
  elevationScale = 1.5,
  cameraMode = 'FPV',
  onCameraModeChange,
  settings = DEFAULT_TERRAIN_3D_SETTINGS,
  onFovChange,
  aglCommand,
  elevationColorConfigId = 'default',
  routes = [],
  activeRouteId,
  bookmarks = [],
  activeBookmarkId,
  unitSystem = 'metric',
}) => {
  const [centerElevation, setCenterElevation] = useState<number>(0);
  const [terrainVersion, setTerrainVersion] = useState<number>(0);
  const [osmPeaks, setOsmPeaks] = useState<PeakInfo[]>([]);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // 初期地点。富士山付近をデフォルトとする
  const defaultLoc = { lat: 35.3606, lng: 138.7274 };
  const target = targetLocation || defaultLoc;

  useEffect(() => {
    getElevationAt(target.lat, target.lng).then(elev => {
      setCenterElevation(elev ?? 0);
    });
  }, [target.lat, target.lng]);

  // ワールド座標原点はジャンプ先に固定し、タイルのLOD基準点（focus）はオービットの注視点に追従させる
  const projection = useMemo(() => createWorldProjection(target.lat, target.lng), [target.lat, target.lng]);
  const [focus, setFocus] = useState<{ lat: number; lng: number }>(target);
  const heightSamplerRef = useRef<HeightSampler | null>(null);

  useEffect(() => {
    setFocus({ lat: target.lat, lng: target.lng });
  }, [target.lat, target.lng, cameraMode]);

  // 周辺の山座データ取得（内蔵データで即時描画＋Overpass APIで表示距離範囲の山名を非同期補完）
  useEffect(() => {
    if (!settings.showPeakLabels) return;
    let cancelled = false;
    fetchOsmPeaksAround(focus.lat, focus.lng, settings.peakLabelRangeKm).then((fetched) => {
      if (!cancelled) {
        setOsmPeaks(fetched);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [focus.lat, focus.lng, settings.showPeakLabels, settings.peakLabelRangeKm]);

  const nearbyPeaks = useMemo(() => {
    if (!settings.showPeakLabels) return [];
    const maxKm = Math.max(settings.peakLabelRangeKm, 10);
    const builtIn = getBuiltInNearbyPeaks(focus.lat, focus.lng, maxKm + 10);
    return mergeAndFilterPeaks(builtIn, osmPeaks, focus.lat, focus.lng, maxKm + 10);
  }, [focus.lat, focus.lng, settings.showPeakLabels, settings.peakLabelRangeKm, osmPeaks]);

  const sunDir = useMemo(
    () => sunDirection(settings.sunAzimuth, settings.sunAltitude),
    [settings.sunAzimuth, settings.sunAltitude],
  );
  const sunLightPos = useMemo(() => sunDir.clone().multiplyScalar(10000).toArray(), [sunDir]);
  const skySunPos = useMemo(() => sunDir.clone().multiplyScalar(100).toArray(), [sunDir]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative', background: 'var(--bg-primary)' }}>
      {onCameraModeChange && (
        <div
          className="glass-panel"
          style={{
            position: 'absolute',
            top: '16px',
            right: '16px',
            zIndex: 20,
            display: 'flex',
            gap: '4px',
            padding: '4px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-md)',
          }}
        >
          <button
            id="camera-mode-fpv"
            type="button"
            onClick={() => onCameraModeChange('FPV')}
            title="一人称視点（ドラッグで首振り、スクロールで昇降）"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              cursor: 'pointer',
              background: cameraMode === 'FPV' ? 'var(--accent-primary)' : 'transparent',
              color: cameraMode === 'FPV' ? 'var(--accent-on-primary)' : 'var(--text-secondary)',
              transition: 'all 0.15s ease',
            }}
          >
            <Eye size={14} />
            <span>一人称視点</span>
          </button>
          <button
            id="camera-mode-orbit"
            type="button"
            onClick={() => onCameraModeChange('ORBIT')}
            title="オービット（ドラッグでターゲット周回・パン）"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              cursor: 'pointer',
              background: cameraMode === 'ORBIT' ? 'var(--accent-primary)' : 'transparent',
              color: cameraMode === 'ORBIT' ? 'var(--accent-on-primary)' : 'var(--text-secondary)',
              transition: 'all 0.15s ease',
            }}
          >
            <Orbit size={14} />
            <span>オービット</span>
          </button>
        </div>
      )}

      {cameraMode === 'FPV' && (
        <div
          className="glass-panel"
          style={{
            position: 'absolute',
            bottom: '12px',
            left: '12px',
            zIndex: 20,
            padding: '5px 10px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-color)',
            fontSize: '11px',
            color: 'var(--text-secondary)',
            pointerEvents: 'none',
          }}
        >
          左ドラッグ: 見回し ｜ 右ドラッグ / WASD / 矢印: 水平飛行 ｜ ホイール / Q・E: 昇降 (Shift: 高速)
        </div>
      )}

      <Canvas camera={{ position: [0, 800, 1500], fov: settings.fov, near: 5, far: 60000 }}>
        <Sky distance={450000} sunPosition={skySunPos as [number, number, number]} turbidity={6} rayleigh={1.5} />
        {settings.fogEnabled && settings.fogLevel > 0 && (
          <fogExp2 attach="fog" args={[FOG_COLOR, settings.fogLevel * FOG_DENSITY_PER_LEVEL]} />
        )}
        {/* 空からの拡散光と地面からの照り返しを半球光で近似する */}
        <hemisphereLight args={['#dbeafe', '#3f3a2e', settings.ambientIntensity]} />
        <directionalLight 
          position={sunLightPos as [number, number, number]} 
          intensity={settings.sunIntensity} 
        />
        
        <ChunkManager
          cameraLat={focus.lat}
          cameraLng={focus.lng}
          centerLat={target.lat}
          centerLng={target.lng}
          elevationScale={elevationScale}
          heightSamplerRef={heightSamplerRef}
          surface={settings.surface}
          solidColor={settings.solidColor}
          wireframe={settings.wireframe}
          elevationColorConfigId={elevationColorConfigId}
          onChunksChange={() => setTerrainVersion((v) => v + 1)}
        />

        <Overlay3DScene
          routes={routes}
          activeRouteId={activeRouteId}
          bookmarks={bookmarks}
          activeBookmarkId={activeBookmarkId}
          peaks={nearbyPeaks}
          showOverlays={settings.showOverlays}
          showPeakLabels={settings.showPeakLabels}
          peakLabelRangeKm={settings.peakLabelRangeKm}
          peakLabelDensity={settings.peakLabelDensity || 'medium'}
          projection={projection}
          elevationScale={elevationScale}
          heightSamplerRef={heightSamplerRef}
          terrainVersion={terrainVersion}
          hudCanvasRef={hudCanvasRef}
          unitSystem={unitSystem}
        />
        
        {cameraMode === 'FPV' ? (
          <FPVCameraController 
            onCameraChange={onCameraChange}
            onFocusChange={(lat, lng) => setFocus({ lat, lng })}
            projection={projection}
            centerElevation={centerElevation} 
            elevationScale={elevationScale}
            heightSamplerRef={heightSamplerRef}
            fov={settings.fov}
            onFovChange={onFovChange}
            aglCommand={aglCommand}
          />
        ) : (
          <OrbitCameraController 
            onCameraChange={onCameraChange} 
            onFocusChange={(lat, lng) => setFocus({ lat, lng })}
            projection={projection}
            centerElevation={centerElevation} 
            elevationScale={elevationScale}
            heightSamplerRef={heightSamplerRef}
            fov={settings.fov}
            aglCommand={aglCommand}
          />
        )}
      </Canvas>

      {/* 山名ラベル（山座同定）・ブックマーク引き出し線を描画する高フレームレート2D HUDオーバーレイ */}
      <canvas
        ref={hudCanvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 10,
        }}
      />
    </div>
  );
};

export default Map3DView;
