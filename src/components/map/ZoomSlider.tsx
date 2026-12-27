import React, { useRef } from 'react';
import { Plus, Minus } from 'lucide-react';
import './ZoomSlider.css';

interface ZoomSliderProps {
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  onZoomChange: (zoom: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
}

export const ZoomSlider: React.FC<ZoomSliderProps> = ({
  zoom,
  minZoom = 2,
  maxZoom = 18,
  onZoomChange,
  onZoomIn,
  onZoomOut,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<boolean>(false);

  const clampedZoom = Math.max(minZoom, Math.min(maxZoom, zoom));
  const percent = ((clampedZoom - minZoom) / (maxZoom - minZoom)) * 100;

  const updateZoomFromClientY = (clientY: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return;
    const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const nextZoom = Math.round((minZoom + ratio * (maxZoom - minZoom)) * 10) / 10;
    onZoomChange(nextZoom);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateZoomFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.preventDefault();
    updateZoomFromClientY(e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === '+') {
      e.preventDefault();
      onZoomChange(Math.min(maxZoom, Math.round((clampedZoom + 0.5) * 10) / 10));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === '-') {
      e.preventDefault();
      onZoomChange(Math.max(minZoom, Math.round((clampedZoom - 0.5) * 10) / 10));
    }
  };

  return (
    <div className="zoom-slider-container glass-panel">
      <button className="zoom-btn" onClick={onZoomIn} title="ズームイン" type="button">
        <Plus size={16} />
      </button>

      <div
        ref={trackRef}
        className="zoom-slider-track"
        role="slider"
        tabIndex={0}
        aria-label="地図ズーム倍率"
        aria-orientation="vertical"
        aria-valuemin={minZoom}
        aria-valuemax={maxZoom}
        aria-valuenow={Math.round(clampedZoom * 10) / 10}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        <div className="zoom-slider-rail">
          <div className="zoom-slider-fill" style={{ height: `${percent}%` }} />
        </div>
        <div className="zoom-slider-thumb" style={{ bottom: `${percent}%` }} />
      </div>

      <button className="zoom-btn" onClick={onZoomOut} title="ズームアウト" type="button">
        <Minus size={16} />
      </button>

      <div className="zoom-level-badge">Z{Math.round(zoom)}</div>
    </div>
  );
};
