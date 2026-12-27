import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
} from 'recharts';
import type { TooltipContentProps } from 'recharts/types/component/Tooltip';
import { TrackRoute, UnitSystem } from '../../types';
import {
  calculateHorizontalDistance,
  computeElevationProfileStats,
  interpolatePoints,
} from '../../utils/measure/measureUtil';
import { getElevationAt } from '../../utils/dem/demDecoder';
import {
  convertDistanceKm,
  convertElevation,
  distanceMajorUnitLabel,
  elevationUnitLabel,
  formatDistance,
  formatElevation,
} from '../../utils/format/unitFormatter';

interface ProfileViewProps {
  route: TrackRoute | null;
  resolution: number;
  unitSystem?: UnitSystem;
  mapType?: '2D' | '3D';
  onMapTypeChange?: (nextType: '2D' | '3D') => void;
}

interface RawProfileDataPoint {
  index: number;
  lat: number;
  lng: number;
  distanceKm: number; // km (水平距離)
  surfaceDistanceKm: number; // km (沿面距離)
  elevationM: number; // m
  slopeDeg: number; // 度
}

interface ChartProfileDataPoint extends RawProfileDataPoint {
  displayDistance: number;
  displayElevation: number;
}

interface MapRouteHoverDetail {
  lat: number;
  lng: number;
  elevation?: number;
  distanceKm?: number;
}

const MapTypeToggle: React.FC<{
  mapType: '2D' | '3D';
  onChange?: (next: '2D' | '3D') => void;
}> = ({ mapType, onChange }) => {
  if (!onChange) return null;
  return (
    <div
      style={{
        display: 'inline-flex',
        gap: '2px',
        padding: '2px',
        borderRadius: 'var(--radius-sm)',
        background: 'var(--bg-tertiary)',
        border: '1px solid var(--border-color)',
      }}
      title="断面図と連動表示する上部マップを切り替え"
    >
      <button
        type="button"
        onClick={() => onChange('2D')}
        style={{
          padding: '3px 9px',
          fontSize: '11px',
          fontWeight: 600,
          border: 'none',
          borderRadius: '3px',
          cursor: 'pointer',
          background: mapType === '2D' ? 'var(--accent-primary)' : 'transparent',
          color: mapType === '2D' ? 'var(--accent-on-primary)' : 'var(--text-secondary)',
        }}
      >
        2D地図
      </button>
      <button
        type="button"
        onClick={() => onChange('3D')}
        style={{
          padding: '3px 9px',
          fontSize: '11px',
          fontWeight: 600,
          border: 'none',
          borderRadius: '3px',
          cursor: 'pointer',
          background: mapType === '3D' ? 'var(--accent-primary)' : 'transparent',
          color: mapType === '3D' ? 'var(--accent-on-primary)' : 'var(--text-secondary)',
        }}
      >
        3Dビュー
      </button>
    </div>
  );
};

// Tooltip レンダリングのタイミングで確実に CustomEvent を dispatch するラッパー。
const lastDispatchedRef = { lat: 0, lng: 0 };
const CustomTooltipWithEvent: React.FC<TooltipContentProps & { unitSystem: UnitSystem }> = (props) => {
  const { active, payload, unitSystem } = props;
  if (active && payload && payload.length) {
    const data = payload[0].payload as ChartProfileDataPoint;
    if (data.lat !== lastDispatchedRef.lat || data.lng !== lastDispatchedRef.lng) {
      lastDispatchedRef.lat = data.lat;
      lastDispatchedRef.lng = data.lng;
      window.dispatchEvent(
        new CustomEvent('profile-hover', {
          detail: {
            lat: data.lat,
            lng: data.lng,
            elevation: data.elevationM,
            distanceKm: data.distanceKm,
          },
        })
      );
    }
    return (
      <div
        style={{
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
          padding: '10px',
          borderRadius: '4px',
          color: 'var(--text-primary)',
          fontSize: '12px',
          lineHeight: '1.5',
          zIndex: 1000,
        }}
      >
        <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>
          距離: {formatDistance(data.distanceKm * 1000, unitSystem)}
        </div>
        <div>
          標高:{' '}
          <span style={{ color: 'var(--accent-primary)', fontWeight: 'bold' }}>
            {formatElevation(data.elevationM, unitSystem, 1)}
          </span>
        </div>
        <div>沿面距離: {formatDistance(data.surfaceDistanceKm * 1000, unitSystem)}</div>
        <div>
          傾斜角: {data.slopeDeg > 0 ? '+' : ''}
          {data.slopeDeg.toFixed(1)}°
        </div>
      </div>
    );
  }
  return null;
};

export const ProfileView: React.FC<ProfileViewProps> = ({
  route,
  resolution,
  unitSystem = 'metric',
  mapType = '2D',
  onMapTypeChange,
}) => {
  const [rawData, setRawData] = useState<RawProfileDataPoint[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  // 3D / 2D マップ上のルートホバーから通知された断面図上の同期インデックス
  const [externalHoverIndex, setExternalHoverIndex] = useState<number | null>(null);

  useEffect(() => {
    let isMounted = true;
    setExternalHoverIndex(null);

    const generateProfileData = async () => {
      if (!route || route.points.length === 0) {
        setRawData([]);
        return;
      }
      setIsLoading(true);

      try {
        const interpolated = interpolatePoints(route.points, resolution);

        let currentDistance = 0;
        let currentSurfaceDistance = 0;
        const result: RawProfileDataPoint[] = [];
        let prevElev = 0;

        for (let i = 0; i < interpolated.length; i++) {
          if (!isMounted) break;
          const p = interpolated[i];

          let elev = 0;
          if ('elevation' in p && typeof (p as { elevation?: unknown }).elevation === 'number' && !p.isInterpolated) {
            elev = (p as { elevation: number }).elevation;
          } else {
            const fetchedElev = await getElevationAt(p.lat, p.lng);
            elev = fetchedElev !== null ? fetchedElev : 0;
          }

          let slopeDeg = 0;
          if (i > 0) {
            const prev = interpolated[i - 1];
            const hDist = calculateHorizontalDistance(prev.lat, prev.lng, p.lat, p.lng);
            const elevDiff = elev - prevElev;
            currentDistance += hDist;

            const sDist = Math.sqrt(hDist * hDist + elevDiff * elevDiff);
            currentSurfaceDistance += sDist;

            if (hDist > 0) {
              slopeDeg = (Math.atan2(elevDiff, hDist) * 180) / Math.PI;
            }
          }

          prevElev = elev;

          result.push({
            index: i,
            lat: p.lat,
            lng: p.lng,
            distanceKm: currentDistance / 1000,
            surfaceDistanceKm: currentSurfaceDistance / 1000,
            elevationM: elev,
            slopeDeg,
          });
        }

        if (isMounted) {
          setRawData(result);
        }
      } catch (err) {
        console.error('Failed to generate profile data', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    generateProfileData();

    return () => {
      isMounted = false;
    };
  }, [route, resolution]);

  const chartData: ChartProfileDataPoint[] = useMemo(
    () =>
      rawData.map((pt) => ({
        ...pt,
        displayDistance: convertDistanceKm(pt.distanceKm, unitSystem),
        displayElevation: convertElevation(pt.elevationM, unitSystem),
      })),
    [rawData, unitSystem]
  );

  const chartDataRef = useRef<ChartProfileDataPoint[]>(chartData);
  chartDataRef.current = chartData;

  // 3D / 2D マップ側からの 'map-route-hover' イベントを受信して断面図カーソルを同期
  useEffect(() => {
    const handleMapRouteHover = (e: Event) => {
      const detail = (e as CustomEvent<MapRouteHoverDetail | null>).detail;
      const pts = chartDataRef.current;
      if (!detail || pts.length === 0) {
        setExternalHoverIndex((prev) => (prev === null ? null : null));
        return;
      }

      let bestIdx = 0;
      let bestMetric = Infinity;

      if (typeof detail.distanceKm === 'number') {
        for (let i = 0; i < pts.length; i++) {
          const diff = Math.abs(pts[i].distanceKm - detail.distanceKm);
          if (diff < bestMetric) {
            bestMetric = diff;
            bestIdx = i;
          }
        }
      } else {
        for (let i = 0; i < pts.length; i++) {
          const d = calculateHorizontalDistance(detail.lat, detail.lng, pts[i].lat, pts[i].lng);
          if (d < bestMetric) {
            bestMetric = d;
            bestIdx = i;
          }
        }
      }

      setExternalHoverIndex((prev) => (prev === bestIdx ? prev : bestIdx));
    };

    window.addEventListener('map-route-hover', handleMapRouteHover);
    return () => {
      window.removeEventListener('map-route-hover', handleMapRouteHover);
    };
  }, []);

  const stats = useMemo(
    () => computeElevationProfileStats(rawData.map((pt) => pt.elevationM)),
    [rawData]
  );

  if (!route) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: 'var(--bg-primary)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            padding: '10px 16px',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-secondary)' }}>断面図</span>
          <MapTypeToggle mapType={mapType} onChange={onMapTypeChange} />
        </div>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
          ルートが選択されていません。サイドパネルの「ルート」タブからルートを選択または作成してください。
        </div>
      </div>
    );
  }

  const totalHorizontalM = rawData.length > 0 ? rawData[rawData.length - 1].distanceKm * 1000 : 0;
  const totalSurfaceM = rawData.length > 0 ? rawData[rawData.length - 1].surfaceDistanceKm * 1000 : 0;
  const strokeColor = route.color || 'var(--accent-primary)';
  const distUnit = distanceMajorUnitLabel(unitSystem);
  const elevUnit = elevationUnitLabel(unitSystem);
  const externalHoverPoint =
    externalHoverIndex !== null && externalHoverIndex < chartData.length
      ? chartData[externalHoverIndex]
      : null;

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        background: 'var(--bg-primary)',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
      }}
    >
      {isLoading && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'var(--bg-glass)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10,
          }}
        >
          <div style={{ color: 'var(--accent-primary)', fontWeight: 'bold' }}>断面図データを計算中...</div>
        </div>
      )}

      <div
        style={{
          padding: '10px 16px',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px 16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <MapTypeToggle mapType={mapType} onChange={onMapTypeChange} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ color: strokeColor, fontSize: '14px' }}>●</span>
            <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>{route.name}</h2>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              (サンプリング間隔: {formatDistance(resolution, unitSystem)})
            </span>
          </div>
        </div>

        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: '12px 16px' }}>
          <span>
            水平距離: <strong style={{ color: 'var(--text-primary)' }}>{formatDistance(totalHorizontalM, unitSystem)}</strong>
          </span>
          <span>
            沿面距離: <strong style={{ color: 'var(--text-primary)' }}>{formatDistance(totalSurfaceM, unitSystem)}</strong>
          </span>
          <span>
            累積標高:{' '}
            <strong style={{ color: 'var(--accent-secondary)' }}>+{formatElevation(stats.elevationGain, unitSystem)}</strong>
            {' / '}
            <strong style={{ color: 'var(--accent-danger)' }}>-{formatElevation(stats.elevationLoss, unitSystem)}</strong>
          </span>
          <span>
            最高 / 最低:{' '}
            <strong style={{ color: 'var(--accent-primary)' }}>{formatElevation(stats.maxElevation, unitSystem)}</strong>
            {' / '}
            <strong style={{ color: 'var(--text-primary)' }}>{formatElevation(stats.minElevation, unitSystem)}</strong>
          </span>
        </div>
      </div>

      <div style={{ flex: 1, padding: '12px 20px 16px 8px', minHeight: 0, position: 'relative' }}>
        {externalHoverPoint && (
          <div
            style={{
              position: 'absolute',
              top: '10px',
              right: '26px',
              zIndex: 15,
              pointerEvents: 'none',
              background: 'var(--bg-glass)',
              border: '1px solid var(--accent-primary)',
              borderRadius: 'var(--radius-sm)',
              padding: '6px 10px',
              fontSize: '11.5px',
              color: 'var(--text-primary)',
              display: 'flex',
              gap: '10px',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <span>
              📍 距離: <strong>{formatDistance(externalHoverPoint.distanceKm * 1000, unitSystem)}</strong>
            </span>
            <span>
              標高: <strong style={{ color: 'var(--accent-primary)' }}>{formatElevation(externalHoverPoint.elevationM, unitSystem, 1)}</strong>
            </span>
            <span>
              傾斜:{' '}
              <strong>
                {externalHoverPoint.slopeDeg > 0 ? '+' : ''}
                {externalHoverPoint.slopeDeg.toFixed(1)}°
              </strong>
            </span>
          </div>
        )}

        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={chartData}
            onMouseMove={() => {
              if (externalHoverIndex !== null) {
                setExternalHoverIndex(null);
              }
            }}
            onMouseLeave={() => {
              lastDispatchedRef.lat = 0;
              lastDispatchedRef.lng = 0;
              window.dispatchEvent(new CustomEvent('profile-hover', { detail: null }));
            }}
          >
            <defs>
              <linearGradient id="colorElevation" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={strokeColor} stopOpacity={0.75} />
                <stop offset="95%" stopColor={strokeColor} stopOpacity={0.08} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
            <XAxis
              dataKey="displayDistance"
              type="number"
              tickFormatter={(val) => `${Number(val).toFixed(1)} ${distUnit}`}
              stroke="var(--text-secondary)"
              tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
            />
            <YAxis
              dataKey="displayElevation"
              type="number"
              domain={['auto', 'auto']}
              tickFormatter={(val) => `${Math.round(Number(val))} ${elevUnit}`}
              stroke="var(--text-secondary)"
              tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
              width={64}
            />
            <Tooltip content={(props) => <CustomTooltipWithEvent {...props} unitSystem={unitSystem} />} />
            <Area
              type="monotone"
              dataKey="displayElevation"
              stroke={strokeColor}
              fillOpacity={1}
              fill="url(#colorElevation)"
              strokeWidth={2}
              activeDot={{ r: 6, fill: strokeColor, stroke: 'var(--bg-primary)', strokeWidth: 2 }}
            />
            {externalHoverPoint && (
              <>
                <ReferenceLine
                  x={externalHoverPoint.displayDistance}
                  stroke="#38bdf8"
                  strokeDasharray="4 3"
                  strokeWidth={2}
                />
                <ReferenceDot
                  x={externalHoverPoint.displayDistance}
                  y={externalHoverPoint.displayElevation}
                  r={6}
                  fill="#0ea5e9"
                  stroke="#ffffff"
                  strokeWidth={2.5}
                />
              </>
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default ProfileView;
