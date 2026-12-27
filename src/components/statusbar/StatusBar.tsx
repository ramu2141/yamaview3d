import React from 'react';
import { AppMode, CursorPosition, Camera3DPosition, CoordFormat, UnitSystem } from '../../types';
import { formatAzimuth, formatCoordPair, formatElevation } from '../../utils/format/unitFormatter';
import { openExternalUrl } from '../../utils/file/saveFile';
import './StatusBar.css';

interface StatusBarProps {
  mode: AppMode;
  cursor: CursorPosition | null;
  camera3d: Camera3DPosition | null;
  unitSystem?: UnitSystem;
  coordFormat?: CoordFormat;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  mode,
  cursor,
  camera3d,
  unitSystem = 'metric',
  coordFormat = 'dms',
}) => {
  return (
    <footer className="app-statusbar glass-panel">
      {mode === '3D' ? (
        <div className="statusbar-section">
          <div className="statusbar-item">
            <span className="statusbar-label">視点:</span>
            <span className="statusbar-value">
              {camera3d
                ? formatCoordPair(camera3d.lat, camera3d.lng, coordFormat)
                : '---'}
            </span>
          </div>
          <div className="statusbar-item">
            <span className="statusbar-label">海抜標高:</span>
            <span className="statusbar-value">
              {camera3d ? formatElevation(camera3d.altitude, unitSystem) : '---'}
            </span>
          </div>
          <div className="statusbar-item">
            <span className="statusbar-label">対地高度 (AGL):</span>
            <span className="statusbar-value statusbar-accent">
              {camera3d ? formatElevation(camera3d.agl, unitSystem) : '---'}
            </span>
          </div>
          <div className="statusbar-item">
            <span className="statusbar-label">方位:</span>
            <span className="statusbar-value">
              {camera3d ? formatAzimuth(camera3d.azimuth) : '---'}
            </span>
          </div>
          <div className="statusbar-item">
            <span className="statusbar-label">仰角:</span>
            <span className="statusbar-value">
              {camera3d ? `${Math.round(camera3d.pitch)}°` : '---'}
            </span>
          </div>
          <div className="statusbar-item">
            <span className="statusbar-label">画角:</span>
            <span className="statusbar-value">
              {camera3d ? `${Math.round(camera3d.fov)}°` : '---'}
            </span>
          </div>
        </div>
      ) : (
        <div className="statusbar-section">
          <div className="statusbar-item">
            <span className="statusbar-label">カーソル:</span>
            <span className="statusbar-value">
              {cursor
                ? formatCoordPair(cursor.lat, cursor.lng, coordFormat)
                : '---'}
            </span>
          </div>
          <div className="statusbar-item">
            <span className="statusbar-label">標高:</span>
            <span className="statusbar-value statusbar-accent">
              {cursor && cursor.elevation !== null
                ? formatElevation(cursor.elevation, unitSystem)
                : '---'}
            </span>
          </div>
        </div>
      )}

      <div className="statusbar-section" style={{ gap: '8px', fontSize: '11px' }}>
        <span className="statusbar-label">出典:</span>
        <a
          href="https://maps.gsi.go.jp/development/ichiran.html"
          onClick={(e) => {
            e.preventDefault();
            openExternalUrl('https://maps.gsi.go.jp/development/ichiran.html');
          }}
          style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}
          title="国土地理院タイル一覧を外部ブラウザで開く"
        >
          国土地理院
        </a>
        <span className="statusbar-label">/</span>
        <a
          href="https://www.openstreetmap.org/copyright"
          onClick={(e) => {
            e.preventDefault();
            openExternalUrl('https://www.openstreetmap.org/copyright');
          }}
          style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}
          title="OpenStreetMap 著作権表示を外部ブラウザで開く"
        >
          © OpenStreetMap
        </a>
      </div>
    </footer>
  );
};
