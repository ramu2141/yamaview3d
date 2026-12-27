import React from 'react';
import { X, Ruler } from 'lucide-react';
import { CoordFormat, UnitSystem } from '../../types';
import { MeasurementResult } from '../../utils/measure/measureUtil';
import {
  formatAzimuth,
  formatCoordPair,
  formatDistance,
  formatElevation,
  formatSignedElevation,
} from '../../utils/format/unitFormatter';
import './MeasureModal.css';

interface MeasureModalProps {
  isOpen: boolean;
  onClose: () => void;
  result: MeasurementResult | null;
  unitSystem?: UnitSystem;
  coordFormat?: CoordFormat;
}

export const MeasureModal: React.FC<MeasureModalProps> = ({
  isOpen,
  onClose,
  result,
  unitSystem = 'metric',
  coordFormat = 'dms',
}) => {
  if (!isOpen || !result) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="measure-modal glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Ruler size={18} color="var(--accent-primary)" />
            距離・高低差計測結果
          </span>
          <button className="modal-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="measure-grid">
            <div className="measure-card">
              <span className="measure-label">水平距離</span>
              <span className="measure-value accent">{formatDistance(result.horizontalDistance, unitSystem)}</span>
            </div>

            <div className="measure-card">
              <span className="measure-label">3D 直線距離</span>
              <span className="measure-value">{formatDistance(result.straightDistance, unitSystem)}</span>
            </div>

            <div className="measure-card">
              <span className="measure-label">標高差</span>
              <span className="measure-value">
                {formatSignedElevation(result.elevationDiff, unitSystem)}
              </span>
            </div>

            <div className="measure-card">
              <span className="measure-label">方位角</span>
              <span className="measure-value">{formatAzimuth(result.bearing)}</span>
            </div>

            <div className="measure-card">
              <span className="measure-label">傾斜角 (角度)</span>
              <span className="measure-value">{result.slopeDeg.toFixed(1)}°</span>
            </div>

            <div className="measure-card">
              <span className="measure-label">傾斜 (勾配%)</span>
              <span className="measure-value">{result.slopePercent.toFixed(1)} %</span>
            </div>
          </div>

          <div
            style={{
              fontSize: '11px',
              color: 'var(--text-muted)',
              marginTop: '12px',
              borderTop: '1px solid var(--border-color)',
              paddingTop: '8px',
            }}
          >
            始点: {formatCoordPair(result.startLat, result.startLng, coordFormat, ', ')}
            {result.startElevation !== undefined && result.startElevation !== null && ` (${formatElevation(result.startElevation, unitSystem)})`}
            <br />
            終点: {formatCoordPair(result.endLat, result.endLng, coordFormat, ', ')}
            {result.endElevation !== undefined && result.endElevation !== null && ` (${formatElevation(result.endElevation, unitSystem)})`}
          </div>
        </div>
      </div>
    </div>
  );
};
