import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Terrain3DSettings, Terrain3DSurface } from '../../types';
import {
  TILE_PROVIDERS,
  SUN_PRESETS,
  AGL_PRESETS,
  PEAK_DENSITY_OPTIONS,
  DEFAULT_TERRAIN_3D_SETTINGS,
} from '../../config/mapSettings';
import { elevationColorConfigs } from '../../config/elevationColors';
import './Terrain3DPanel.css';

interface Terrain3DPanelProps {
  settings: Terrain3DSettings;
  onChange: (settings: Terrain3DSettings) => void;
  elevationScale: number;
  onElevationScaleChange: (scale: number) => void;
  elevationColorConfigId: string;
  onElevationColorConfigIdChange: (id: string) => void;
  onSelectAglPreset?: (aglMeters: number) => void;
}

const SURFACE_OPTIONS: { id: Terrain3DSurface; name: string }[] = [
  { id: 'gsi-photo', name: TILE_PROVIDERS['gsi-photo'].name },
  { id: 'gsi-std', name: TILE_PROVIDERS['gsi-std'].name },
  { id: 'gsi-pale', name: TILE_PROVIDERS['gsi-pale'].name },
  { id: 'osm', name: TILE_PROVIDERS['osm'].name },
  { id: 'elevation-color', name: '標高色分け' },
  { id: 'solid', name: '単色' },
];

const AZIMUTH_LABELS = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
const azimuthLabel = (deg: number) => AZIMUTH_LABELS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];

/** ラベル・現在値つきスライダー */
const Slider: React.FC<{
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}> = ({ id, label, value, min, max, step, display, onChange }) => (
  <div className="t3d-slider">
    <div className="t3d-slider-head">
      <label htmlFor={id}>{label}</label>
      <span className="t3d-slider-value">{display}</span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
    />
  </div>
);

/**
 * SidePanel「表示」タブ内の3D設定パネル。地形表面・太陽光・フォグ・高度な設定をリアルタイムに調整する。
 */
export const Terrain3DPanel: React.FC<Terrain3DPanelProps> = ({
  settings,
  onChange,
  elevationScale,
  onElevationScaleChange,
  elevationColorConfigId,
  onElevationColorConfigIdChange,
  onSelectAglPreset,
}) => {
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const update = (patch: Partial<Terrain3DSettings>) => onChange({ ...settings, ...patch });

  return (
    <div className="t3d-panel">
      <section>
        <div className="sidepanel-section-title">地形の表面</div>
        <div className="tile-option-grid">
          {SURFACE_OPTIONS.map((opt) => (
            <div
              key={opt.id}
              id={`t3d-surface-${opt.id}`}
              className={`tile-option-card ${settings.surface === opt.id ? 'active' : ''}`}
              onClick={() => update({ surface: opt.id })}
            >
              {opt.name}
            </div>
          ))}
        </div>

        {settings.surface === 'elevation-color' && (
          <div className="t3d-sub">
            <label htmlFor="t3d-color-profile" className="t3d-caption">色分けプロファイル（2Dと共通）</label>
            <select
              id="t3d-color-profile"
              className="text-input"
              value={elevationColorConfigId}
              onChange={(e) => onElevationColorConfigIdChange(e.target.value)}
            >
              {elevationColorConfigs.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        )}

        {settings.surface === 'solid' && (
          <div className="t3d-sub t3d-row">
            <label htmlFor="t3d-solid-color" className="t3d-caption">表面色</label>
            <input
              id="t3d-solid-color"
              type="color"
              value={settings.solidColor}
              onChange={(e) => update({ solidColor: e.target.value })}
            />
          </div>
        )}
      </section>

      <section>
        <div className="sidepanel-section-title">視点・カメラ（ドローン高度 / 画角）</div>
        <div>
          <div className="t3d-caption" style={{ marginBottom: '6px' }}>対地高度（AGL）プリセット</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '4px' }}>
            {AGL_PRESETS.map((p) => (
              <button
                key={p.id}
                id={`t3d-agl-${p.id}`}
                type="button"
                className="btn t3d-preset"
                onClick={() => onSelectAglPreset && onSelectAglPreset(p.agl)}
                title={`地表からの高さを ${p.label} に設定`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <Slider
          id="t3d-fov"
          label="画角 (FOV)"
          value={settings.fov}
          min={20}
          max={100}
          step={1}
          display={`${Math.round(settings.fov)}°`}
          onChange={(v) => update({ fov: v })}
        />
      </section>

      <section>
        <div className="sidepanel-section-title">オーバーレイ・山名表示</div>
        <label className="t3d-check">
          <input
            id="t3d-show-overlays"
            type="checkbox"
            checked={settings.showOverlays}
            onChange={(e) => update({ showOverlays: e.target.checked })}
          />
          ルート・保存地点を3D表示
        </label>
        <label className="t3d-check">
          <input
            id="t3d-show-peaks"
            type="checkbox"
            checked={settings.showPeakLabels}
            onChange={(e) => update({ showPeakLabels: e.target.checked })}
          />
          山名ラベル（山座同定）を表示
        </label>
        {settings.showPeakLabels && (
          <div className="t3d-sub" style={{ gap: '10px' }}>
            <div>
              <div className="t3d-caption" style={{ marginBottom: '6px' }}>山名の表示量</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                {PEAK_DENSITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    id={`t3d-peak-density-${opt.id}`}
                    type="button"
                    className={`btn t3d-preset ${(settings.peakLabelDensity || 'medium') === opt.id ? 'active' : ''}`}
                    onClick={() => update({ peakLabelDensity: opt.id })}
                    title={opt.description}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px' }}>
                {PEAK_DENSITY_OPTIONS.find((o) => o.id === (settings.peakLabelDensity || 'medium'))?.description}
              </div>
            </div>

            <Slider
              id="t3d-peak-range"
              label="山名の表示距離"
              value={settings.peakLabelRangeKm}
              min={10}
              max={50}
              step={5}
              display={`${settings.peakLabelRangeKm} km`}
              onChange={(v) => update({ peakLabelRangeKm: v })}
            />
          </div>
        )}
      </section>

      <section>
        <div className="sidepanel-section-title">太陽光ライティング</div>
        <div className="t3d-presets">
          {SUN_PRESETS.map((p) => (
            <button
              key={p.id}
              id={`t3d-sun-${p.id}`}
              className={`btn t3d-preset ${settings.sunAzimuth === p.azimuth && settings.sunAltitude === p.altitude ? 'active' : ''}`}
              onClick={() => update({ sunAzimuth: p.azimuth, sunAltitude: p.altitude })}
            >
              {p.name}
            </button>
          ))}
        </div>
        <Slider
          id="t3d-sun-azimuth"
          label="方位角"
          value={settings.sunAzimuth}
          min={0}
          max={359}
          step={1}
          display={`${settings.sunAzimuth}° (${azimuthLabel(settings.sunAzimuth)})`}
          onChange={(v) => update({ sunAzimuth: v })}
        />
        <Slider
          id="t3d-sun-altitude"
          label="仰角"
          value={settings.sunAltitude}
          min={2}
          max={85}
          step={1}
          display={`${settings.sunAltitude}°`}
          onChange={(v) => update({ sunAltitude: v })}
        />
        <Slider
          id="t3d-sun-intensity"
          label="太陽光の強さ"
          value={settings.sunIntensity}
          min={0}
          max={4}
          step={0.1}
          display={settings.sunIntensity.toFixed(1)}
          onChange={(v) => update({ sunIntensity: v })}
        />
        <Slider
          id="t3d-ambient-intensity"
          label="環境光の強さ"
          value={settings.ambientIntensity}
          min={0}
          max={2}
          step={0.05}
          display={settings.ambientIntensity.toFixed(2)}
          onChange={(v) => update({ ambientIntensity: v })}
        />
      </section>

      <section>
        <div className="sidepanel-section-title">環境エフェクト</div>
        <label className="t3d-check">
          <input
            id="t3d-fog"
            type="checkbox"
            checked={settings.fogEnabled}
            onChange={(e) => update({ fogEnabled: e.target.checked })}
          />
          フォグ（遠景の霞み）
        </label>
        {settings.fogEnabled && (
          <Slider
            id="t3d-fog-level"
            label="フォグ濃度"
            value={settings.fogLevel}
            min={0}
            max={100}
            step={1}
            display={`${settings.fogLevel}`}
            onChange={(v) => update({ fogLevel: v })}
          />
        )}
      </section>

      <section>
        <button
          id="t3d-advanced-toggle"
          type="button"
          className="btn t3d-advanced-toggle"
          onClick={() => setShowAdvanced((prev) => !prev)}
        >
          {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>高度な設定</span>
        </button>

        {showAdvanced && (
          <div className="t3d-advanced-box">
            <label className="t3d-check">
              <input
                id="t3d-wireframe"
                type="checkbox"
                checked={settings.wireframe}
                onChange={(e) => update({ wireframe: e.target.checked })}
              />
              ワイヤーフレーム表示
            </label>

            <Slider
              id="t3d-exaggeration"
              label="標高強調"
              value={elevationScale}
              min={1}
              max={3}
              step={0.1}
              display={`${elevationScale.toFixed(1)}x`}
              onChange={onElevationScaleChange}
            />
          </div>
        )}
      </section>

      <button
        id="t3d-reset"
        className="btn t3d-reset"
        onClick={() => {
          onChange(DEFAULT_TERRAIN_3D_SETTINGS);
          onElevationScaleChange(1.0);
        }}
      >
        既定値に戻す
      </button>
    </div>
  );
};
