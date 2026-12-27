import React, { useState, useEffect } from 'react';
import {
  X,
  Settings,
  Trash2,
  AlertTriangle,
  Monitor,
  Moon,
  Sun,
  Download,
  Upload,
  RotateCcw,
  ExternalLink,
} from 'lucide-react';
import { AccentColorId, AppSettings, CoordFormat, ThemeMode, UnitSystem } from '../../types';
import {
  ACCENT_COLOR_PRESETS,
  DEFAULT_APP_SETTINGS,
  ENABLE_ACCENT_COLOR_PICKER,
} from '../../config/mapSettings';
import { clearDemCache, getDemCacheStats } from '../../utils/dem/demDecoder';
import { clearTileTextureCache } from '../../utils/map/tileTexture';
import { openExternalUrl } from '../../utils/file/saveFile';
import './JumpModal.css';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onSaveSettings: (settings: AppSettings) => void;
  onPreviewTheme?: (theme: ThemeMode | null) => void;
  onPreviewAccent?: (accent: AccentColorId | null) => void;
  profileResolution: number;
  onSaveProfileResolution: (res: number) => void;
  onExportBackup?: () => Promise<string | null>;
  onImportBackup?: (bytes: Uint8Array) => Promise<void>;
  onResetAllData?: () => void;
}

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: React.ReactNode }[] = [
  { value: 'system', label: 'OS設定に合わせる', icon: <Monitor size={14} /> },
  { value: 'dark', label: 'ダーク', icon: <Moon size={14} /> },
  { value: 'light', label: 'ライト', icon: <Sun size={14} /> },
];

const CACHE_LIMIT_OPTIONS: { value: number; label: string }[] = [
  { value: 200, label: '200 タイル（省メモリ・最大 約50 MB）' },
  { value: 500, label: '500 タイル（標準・最大 約125 MB）' },
  { value: 1000, label: '1,000 タイル（高速・最大 約250 MB）' },
  { value: 2000, label: '2,000 タイル（大容量・最大 約500 MB）' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
  onPreviewTheme,
  onPreviewAccent,
  profileResolution,
  onSaveProfileResolution,
  onExportBackup,
  onImportBackup,
  onResetAllData,
}) => {
  const [theme, setTheme] = useState<ThemeMode>(settings.theme || 'system');
  const [accentColor, setAccentColor] = useState<AccentColorId>(settings.accentColor || 'teal');
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(settings.unitSystem);
  const [coordFormat, setCoordFormat] = useState<CoordFormat>(settings.coordFormat);
  const [demCacheMaxTiles, setDemCacheMaxTiles] = useState<number>(settings.demCacheMaxTiles);
  // キーボード編集時に途中経過（空文字や1桁入力）を妨げないよう文字列として保持する
  const [resolutionInput, setResolutionInput] = useState<string>(String(profileResolution));
  const [cacheStats, setCacheStats] = useState(() => getDemCacheStats());
  const [cacheClearedNotice, setCacheClearedNotice] = useState<boolean>(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTheme(settings.theme || 'system');
      setAccentColor(settings.accentColor || 'teal');
      setUnitSystem(settings.unitSystem);
      setCoordFormat(settings.coordFormat);
      setDemCacheMaxTiles(settings.demCacheMaxTiles);
      setResolutionInput(String(profileResolution));
      setCacheStats(getDemCacheStats());
      setCacheClearedNotice(false);
      setBackupNotice(null);
      setBackupError(null);
    }
  }, [isOpen, settings, profileResolution]);

  if (!isOpen) return null;

  const normalizeResolution = (raw: string): number => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || raw.trim() === '') {
      return Math.max(10, profileResolution);
    }
    return Math.max(10, Math.round(parsed));
  };

  const handleThemeSelect = (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    if (onPreviewTheme) {
      onPreviewTheme(nextTheme);
    }
  };

  const handleAccentSelect = (nextAccent: AccentColorId) => {
    setAccentColor(nextAccent);
    if (onPreviewAccent) {
      onPreviewAccent(nextAccent);
    }
  };

  const clearPreviews = () => {
    if (onPreviewTheme) onPreviewTheme(null);
    if (onPreviewAccent) onPreviewAccent(null);
  };

  const handleCancel = () => {
    clearPreviews();
    onClose();
  };

  const handleClearCache = () => {
    clearDemCache();
    clearTileTextureCache();
    setCacheStats(getDemCacheStats());
    setCacheClearedNotice(true);
  };

  const handleExportClick = async () => {
    if (!onExportBackup) return;
    setBackupNotice(null);
    setBackupError(null);
    try {
      const saved = await onExportBackup();
      if (saved) {
        setBackupNotice(`バックアップを保存しました: ${saved}`);
      }
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : 'バックアップの書き出しに失敗しました。'
      );
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportBackup) return;

    setBackupNotice(null);
    setBackupError(null);

    const reader = new FileReader();
    reader.onload = async (ev) => {
      const buffer = ev.target?.result;
      if (!(buffer instanceof ArrayBuffer)) return;
      if (
        !window.confirm(
          'バックアップファイルから設定・保存地点・ルートを復元しますか？（現在のデータは上書きされます）'
        )
      ) {
        return;
      }
      try {
        await onImportBackup(new Uint8Array(buffer));
        setBackupNotice('バックアップからデータを復元しました。');
      } catch (err) {
        setBackupError(
          err instanceof Error ? err.message : 'バックアップファイルの読み込みに失敗しました。'
        );
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleResetClick = () => {
    if (!onResetAllData) return;
    if (
      !window.confirm(
        '登録済みのルート・保存地点・各種設定をすべて消去し、アプリを初期状態にリセットしますか？\n（必要な場合は先にバックアップ保存を行ってください）'
      )
    ) {
      return;
    }
    clearPreviews();
    onResetAllData();
    setTheme(DEFAULT_APP_SETTINGS.theme);
    setAccentColor(DEFAULT_APP_SETTINGS.accentColor);
    setUnitSystem(DEFAULT_APP_SETTINGS.unitSystem);
    setCoordFormat(DEFAULT_APP_SETTINGS.coordFormat);
    setDemCacheMaxTiles(DEFAULT_APP_SETTINGS.demCacheMaxTiles);
    setResolutionInput('50');
    setCacheStats(getDemCacheStats());
    setBackupError(null);
    setBackupNotice('すべてのデータと設定を初期状態にリセットしました。');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const finalResolution = normalizeResolution(resolutionInput);
    clearPreviews();
    onSaveSettings({
      theme,
      accentColor,
      unitSystem,
      coordFormat,
      demCacheMaxTiles,
    });
    onSaveProfileResolution(finalResolution);
    onClose();
  };

  const estimatedMB = (cacheStats.estimatedBytes / (1024 * 1024)).toFixed(1);

  return (
    <div className="modal-overlay" onClick={handleCancel}>
      <div className="jump-modal glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings size={18} color="var(--accent-primary)" />
            設定
          </span>
          <button className="modal-close-btn" onClick={handleCancel} type="button">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div className="modal-body" style={{ maxHeight: '520px', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
                テーマ（外観）
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                {THEME_OPTIONS.map((opt) => {
                  const isSelected = theme === opt.value;
                  return (
                    <label
                      key={opt.value}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        padding: '8px 6px',
                        borderRadius: 'var(--radius-sm)',
                        border: isSelected ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                        background: isSelected ? 'var(--accent-glow)' : 'var(--bg-tertiary)',
                        color: isSelected ? 'var(--accent-primary)' : 'var(--text-primary)',
                        fontWeight: isSelected ? 600 : 500,
                        cursor: 'pointer',
                        fontSize: '12px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <input
                        type="radio"
                        name="appTheme"
                        value={opt.value}
                        checked={isSelected}
                        onChange={() => handleThemeSelect(opt.value)}
                        style={{ display: 'none' }}
                      />
                      {opt.icon}
                      <span>{opt.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* アクセントカラー選択UI（現在はティール固定のため非表示。ENABLE_ACCENT_COLOR_PICKER を true にすると再表示可能） */}
            {ENABLE_ACCENT_COLOR_PICKER && (
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
                  アクセントカラー（強調色）
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                  {ACCENT_COLOR_PRESETS.map((preset) => {
                    const isSelected = accentColor === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleAccentSelect(preset.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '7px',
                          padding: '7px 8px',
                          borderRadius: 'var(--radius-sm)',
                          border: isSelected ? '1.5px solid var(--accent-primary)' : '1px solid var(--border-color)',
                          background: isSelected ? 'var(--accent-glow)' : 'var(--bg-tertiary)',
                          color: isSelected ? 'var(--accent-primary)' : 'var(--text-primary)',
                          fontWeight: isSelected ? 600 : 500,
                          fontSize: '11.5px',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                        }}
                      >
                        <span
                          style={{
                            width: '12px',
                            height: '12px',
                            borderRadius: '50%',
                            background: preset.swatch,
                            flexShrink: 0,
                            boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.2)',
                          }}
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{preset.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
                単位系（標高・距離）
              </label>
              <div style={{ display: 'flex', gap: '12px' }}>
                <label
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: unitSystem === 'metric' ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                    background: unitSystem === 'metric' ? 'var(--accent-glow)' : 'var(--bg-tertiary)',
                    cursor: 'pointer',
                    fontSize: '12px',
                  }}
                >
                  <input
                    type="radio"
                    name="unitSystem"
                    value="metric"
                    checked={unitSystem === 'metric'}
                    onChange={() => setUnitSystem('metric')}
                  />
                  <span>メートル法 (m / km)</span>
                </label>
                <label
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: unitSystem === 'imperial' ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                    background: unitSystem === 'imperial' ? 'var(--accent-glow)' : 'var(--bg-tertiary)',
                    cursor: 'pointer',
                    fontSize: '12px',
                  }}
                >
                  <input
                    type="radio"
                    name="unitSystem"
                    value="imperial"
                    checked={unitSystem === 'imperial'}
                    onChange={() => setUnitSystem('imperial')}
                  />
                  <span>ヤード・ポンド法 (ft / mi)</span>
                </label>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
                座標表示形式
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: coordFormat === 'dms' ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                    background: coordFormat === 'dms' ? 'var(--accent-glow)' : 'var(--bg-tertiary)',
                    cursor: 'pointer',
                    fontSize: '12px',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      type="radio"
                      name="coordFormat"
                      value="dms"
                      checked={coordFormat === 'dms'}
                      onChange={() => setCoordFormat('dms')}
                    />
                    60進数 (度分秒 / DMS)
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                    35°21'38.2" N, 138°43'38.6" E
                  </span>
                </label>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: coordFormat === 'decimal' ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
                    background: coordFormat === 'decimal' ? 'var(--accent-glow)' : 'var(--bg-tertiary)',
                    cursor: 'pointer',
                    fontSize: '12px',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      type="radio"
                      name="coordFormat"
                      value="decimal"
                      checked={coordFormat === 'decimal'}
                      onChange={() => setCoordFormat('decimal')}
                    />
                    10進数 (度)
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                    35.3606° N, 138.7274° E
                  </span>
                </label>
              </div>
            </div>

            <div>
              <label
                htmlFor="settings-profile-resolution"
                style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}
              >
                断面図のサンプリング間隔 (m)
              </label>
              <input
                id="settings-profile-resolution"
                type="number"
                step={10}
                className="input-field"
                style={{ fontSize: '13px', boxSizing: 'border-box' }}
                value={resolutionInput}
                onChange={(e) => setResolutionInput(e.target.value)}
                onBlur={() => setResolutionInput(String(normalizeResolution(resolutionInput)))}
              />
              <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: '6px 0 0 0', lineHeight: 1.5 }}>
                ルート上の標高データを取得する間隔です（最小: 10m、推奨: 30〜100m）。
              </p>
              <div
                style={{
                  marginTop: '6px',
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'rgba(245, 158, 11, 0.1)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  color: 'var(--accent-warning)',
                  fontSize: '11px',
                  lineHeight: 1.5,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '6px',
                }}
              >
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>
                  数値を小さくしすぎると、標高データの細かな誤差（ノイズ）まで拾ってしまうため、<strong>累積標高（上り・下り）が実際より異常に大きく算出される</strong>ほか、計算に時間がかかります。
                </span>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
                標高タイル（DEM）メモリキャッシュ容量
              </label>
              <select
                className="input-field"
                style={{ fontSize: '13px' }}
                value={demCacheMaxTiles}
                onChange={(e) => setDemCacheMaxTiles(Number(e.target.value))}
              >
                {CACHE_LIMIT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div
                style={{
                  marginTop: '8px',
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-tertiary)',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                }}
              >
                <div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    現在の使用量: <strong>{cacheStats.count}</strong> / {cacheStats.maxEntries} タイル（約 {estimatedMB} MB）
                  </div>
                  {cacheClearedNotice && (
                    <div style={{ fontSize: '11px', color: 'var(--accent-primary)', marginTop: '2px' }}>
                      キャッシュをクリアしました。
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ fontSize: '11px', padding: '4px 8px' }}
                  onClick={handleClearCache}
                  disabled={cacheStats.count === 0}
                >
                  <Trash2 size={13} />
                  <span>クリア</span>
                </button>
              </div>
            </div>

            {(onExportBackup || onImportBackup) && (
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
                  保存データのバックアップ（設定・地点JSON + ルートCSV のZIP圧縮）
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {onExportBackup && (
                    <button
                      type="button"
                      className="btn"
                      style={{ flex: 1, justifyContent: 'center', fontSize: '12px' }}
                      onClick={handleExportClick}
                    >
                      <Download size={14} />
                      <span>バックアップ保存 (.zip)</span>
                    </button>
                  )}
                  {onImportBackup && (
                    <label
                      className="btn"
                      style={{ flex: 1, justifyContent: 'center', fontSize: '12px' }}
                    >
                      <Upload size={14} />
                      <span>バックアップから復元</span>
                      <input
                        type="file"
                        accept=".zip,.json,application/zip,application/json"
                        style={{ display: 'none' }}
                        onChange={handleImportFile}
                      />
                    </label>
                  )}
                </div>
                {backupNotice && (
                  <p style={{ fontSize: '11px', color: 'var(--accent-primary)', marginTop: '6px' }}>
                    {backupNotice}
                  </p>
                )}
                {backupError && (
                  <p style={{ fontSize: '11px', color: 'var(--accent-danger)', marginTop: '6px' }}>
                    {backupError}
                  </p>
                )}
                {onResetAllData && (
                  <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px dashed var(--border-color)' }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={handleResetClick}
                      style={{
                        width: '100%',
                        justifyContent: 'center',
                        fontSize: '12px',
                        color: 'var(--accent-danger)',
                        borderColor: 'rgba(239, 68, 68, 0.35)',
                      }}
                    >
                      <RotateCcw size={14} />
                      <span>すべてのデータを初期状態にリセット</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border-color)',
                fontSize: '11.5px',
                lineHeight: 1.6,
                color: 'var(--text-secondary)',
              }}
            >
              <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '4px' }}>
                YamaView3D v0.1.0（MIT License / © 2026 ramu2141）
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '6px' }}>
                地図・標高・地名・山岳データは以下の公開データを利用しています：
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px' }}>
                <a
                  href="https://maps.gsi.go.jp/development/ichiran.html"
                  onClick={(e) => {
                    e.preventDefault();
                    openExternalUrl('https://maps.gsi.go.jp/development/ichiran.html');
                  }}
                  style={{
                    color: 'var(--accent-primary)',
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span>国土地理院（地理院タイル・標高タイル・地名検索API）</span>
                  <ExternalLink size={11} />
                </a>
                <a
                  href="https://www.openstreetmap.org/copyright"
                  onClick={(e) => {
                    e.preventDefault();
                    openExternalUrl('https://www.openstreetmap.org/copyright');
                  }}
                  style={{
                    color: 'var(--accent-primary)',
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span>© OpenStreetMap contributors (ODbL / Overpass API)</span>
                  <ExternalLink size={11} />
                </a>
                <a
                  href="https://github.com/ramu2141/yamaview3d"
                  onClick={(e) => {
                    e.preventDefault();
                    openExternalUrl('https://github.com/ramu2141/yamaview3d');
                  }}
                  style={{
                    color: 'var(--accent-primary)',
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span>GitHub リポジトリ (ramu2141/yamaview3d)</span>
                  <ExternalLink size={11} />
                </a>
              </div>
            </div>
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
            <button type="button" className="btn" onClick={handleCancel}>
              キャンセル
            </button>
            <button type="submit" className="btn btn-primary">
              保存
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
