import React, { useState, useEffect, useMemo } from 'react';
import { X, Route as RouteIcon } from 'lucide-react';
import { RoutePoint, UnitSystem } from '../../types';
import { ROUTE_COLOR_PRESETS } from '../../config/mapSettings';
import { calculateHorizontalDistance } from '../../utils/measure/measureUtil';
import { formatDistance, formatElevation } from '../../utils/format/unitFormatter';
import './JumpModal.css';

interface RouteSaveModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  defaultName: string;
  defaultColor: string;
  points?: RoutePoint[];
  unitSystem?: UnitSystem;
  onSave: (name: string, color: string) => void;
  onCancel: () => void;
}

export const RouteSaveModal: React.FC<RouteSaveModalProps> = ({
  isOpen,
  mode,
  defaultName,
  defaultColor,
  points,
  unitSystem = 'metric',
  onSave,
  onCancel,
}) => {
  const [name, setName] = useState<string>(defaultName);
  const [color, setColor] = useState<string>(defaultColor);

  useEffect(() => {
    if (isOpen) {
      setName(defaultName);
      setColor(defaultColor);
    }
  }, [isOpen, defaultName, defaultColor]);

  const previewStats = useMemo(() => {
    if (!points || points.length < 2) return null;
    let distance = 0;
    let gain = 0;
    let loss = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i];
      const p2 = points[i + 1];
      distance += calculateHorizontalDistance(p1.lat, p1.lng, p2.lat, p2.lng);
      if (p1.elevation !== undefined && p2.elevation !== undefined) {
        const diff = p2.elevation - p1.elevation;
        if (diff > 0) gain += diff;
        else loss += Math.abs(diff);
      }
    }
    return { count: points.length, distance, gain, loss };
  }, [points]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave(trimmed, color);
  };

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="jump-modal glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <RouteIcon size={18} color={color} />
            {mode === 'edit' ? 'ルートの名前・色を編集' : 'ルートの保存'}
          </span>
          <button className="modal-close-btn" onClick={onCancel} type="button">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                ルート名:
              </label>
              <input
                type="text"
                className="input-field"
                placeholder="例: 富士山 吉田ルート"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                線の色:
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                {ROUTE_COLOR_PRESETS.map((preset) => {
                  const isSelected = color.toLowerCase() === preset.color.toLowerCase();
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.name}
                      onClick={() => setColor(preset.color)}
                      style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '50%',
                        background: preset.color,
                        border: isSelected ? '2.5px solid var(--bg-primary)' : '2px solid transparent',
                        boxShadow: isSelected ? `0 0 0 2px ${preset.color}` : 'none',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    />
                  );
                })}
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginLeft: 'auto',
                    fontSize: '11px',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                  }}
                >
                  <span>カスタム</span>
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    style={{
                      width: '34px',
                      height: '26px',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-sm)',
                      background: 'transparent',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  />
                </label>
              </div>
            </div>

            {previewStats && (
              <div
                style={{
                  fontSize: '12px',
                  color: 'var(--text-secondary)',
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-tertiary)',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '6px',
                }}
              >
                <span>経由点: {previewStats.count} 点</span>
                <span>距離: {formatDistance(previewStats.distance, unitSystem)}</span>
                <span>
                  累積標高: +{formatElevation(previewStats.gain, unitSystem)} / -{formatElevation(previewStats.loss, unitSystem)}
                </span>
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '8px',
              padding: '12px 16px',
              borderTop: '1px solid var(--border-color)',
            }}
          >
            <button type="button" className="btn" onClick={onCancel}>
              キャンセル
            </button>
            <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
              保存
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
