import React, { useState } from 'react';
import { Layers, MapPin, Navigation, Download } from 'lucide-react';
import { MapTileProvider, Bookmark, TrackRoute, AppMode, Terrain3DSettings, UnitSystem, CoordFormat } from '../../types';
import { elevationColorConfigs } from '../../config/elevationColors';
import { DEFAULT_TERRAIN_3D_SETTINGS } from '../../config/mapSettings';
import { formatCoordPair, formatDistance, formatElevation } from '../../utils/format/unitFormatter';
import { Terrain3DPanel } from './Terrain3DPanel';
import './SidePanel.css';

interface SidePanelProps {
  isOpen: boolean;
  mode: AppMode;
  currentTile: MapTileProvider;
  onTileChange: (tile: MapTileProvider) => void;
  bookmarks: Bookmark[];
  onSelectBookmark: (b: Bookmark) => void;
  routes: TrackRoute[];
  onToggleRouteVisibility: (id: string) => void;
  onStartRouteCreation: (startLat?: number, startLng?: number) => void;
  onImportGPX: (content: string, fileName: string) => void;
  onDeleteRoute?: (id: string) => void;
  onEditRouteMeta?: (route: TrackRoute) => void;
  onExportGPX?: (route: TrackRoute) => void;
  onEditRouteGeometry?: (id: string) => void;
  activeRouteId?: string | null;
  onSelectRoute?: (id: string) => void;
  onDeleteBookmark?: (id: string) => void;
  onEditBookmark?: (b: Bookmark) => void;
  activeBookmarkId?: string | null;
  onReorderBookmarks?: (bookmarks: Bookmark[]) => void;
  showHillshade?: boolean;
  onSaveShowHillshade?: (show: boolean) => void;
  showElevationColor?: boolean;
  onSaveShowElevationColor?: (show: boolean) => void;
  elevationColorConfigId?: string;
  onSaveElevationColorConfigId?: (id: string) => void;
  elevationColorOpacity?: number;
  onSaveElevationColorOpacity?: (opacity: number) => void;
  show2DPeakLabels?: boolean;
  onSaveShow2DPeakLabels?: (show: boolean) => void;
  terrain3DSettings?: Terrain3DSettings;
  onSaveTerrain3DSettings?: (settings: Terrain3DSettings) => void;
  elevationScale?: number;
  onSaveElevationScale?: (scale: number) => void;
  onSelectAglPreset?: (aglMeters: number) => void;
  unitSystem?: UnitSystem;
  coordFormat?: CoordFormat;
}

export const SidePanel: React.FC<SidePanelProps> = ({
  isOpen,
  mode,
  currentTile,
  onTileChange,
  bookmarks,
  onSelectBookmark,
  routes,
  onToggleRouteVisibility,
  onStartRouteCreation,
  onImportGPX,
  onDeleteRoute,
  onEditRouteMeta,
  onExportGPX,
  onEditRouteGeometry,
  activeRouteId,
  onSelectRoute,
  onDeleteBookmark,
  onEditBookmark,
  activeBookmarkId,
  onReorderBookmarks,
  showHillshade = false,
  onSaveShowHillshade,
  showElevationColor = false,
  onSaveShowElevationColor,
  elevationColorConfigId = 'default',
  onSaveElevationColorConfigId,
  elevationColorOpacity = 0.5,
  onSaveElevationColorOpacity,
  show2DPeakLabels = false,
  onSaveShow2DPeakLabels,
  terrain3DSettings = DEFAULT_TERRAIN_3D_SETTINGS,
  onSaveTerrain3DSettings,
  elevationScale = 1.0,
  onSaveElevationScale,
  onSelectAglPreset,
  unitSystem = 'metric',
  coordFormat = 'dms',
}) => {
  const [activeTab, setActiveTab] = useState<'display' | 'routes' | 'bookmarks'>('display');

  const tileOptions: { id: MapTileProvider; name: string; fullWidth?: boolean }[] = [
    { id: 'gsi-std', name: '国土地理院 標準' },
    { id: 'gsi-pale', name: '国土地理院 淡色' },
    { id: 'gsi-photo', name: '国土地理院 写真' },
    { id: 'osm', name: 'OpenStreetMap' },
    { id: 'none', name: '背景なし（標高色分け・陰影のみ）', fullWidth: true },
  ];

  return (
    <aside className={`app-sidepanel glass-panel ${!isOpen ? 'closed' : ''}`}>
      <div className="sidepanel-tabs">
        <button
          className={`sidepanel-tab ${activeTab === 'display' ? 'active' : ''}`}
          onClick={() => setActiveTab('display')}
        >
          <Layers size={16} />
          <span>表示</span>
        </button>
        <button
          className={`sidepanel-tab ${activeTab === 'routes' ? 'active' : ''}`}
          onClick={() => setActiveTab('routes')}
        >
          <Navigation size={16} />
          <span>ルート</span>
        </button>
        <button
          className={`sidepanel-tab ${activeTab === 'bookmarks' ? 'active' : ''}`}
          onClick={() => setActiveTab('bookmarks')}
        >
          <MapPin size={16} />
          <span>保存地点</span>
        </button>
      </div>

      <div className="sidepanel-content">
        {activeTab === 'display' && (
          mode === '3D' ? (
            <Terrain3DPanel
              settings={terrain3DSettings}
              onChange={(s) => onSaveTerrain3DSettings && onSaveTerrain3DSettings(s)}
              elevationScale={elevationScale}
              onElevationScaleChange={(v) => onSaveElevationScale && onSaveElevationScale(v)}
              elevationColorConfigId={elevationColorConfigId}
              onElevationColorConfigIdChange={(id) => onSaveElevationColorConfigId && onSaveElevationColorConfigId(id)}
              onSelectAglPreset={onSelectAglPreset}
            />
          ) : (
            <div>
              <div className="sidepanel-section-title">背景地図タイル</div>
              <div className="tile-option-grid">
                {tileOptions.map((opt) => (
                  <div
                    key={opt.id}
                    className={`tile-option-card ${currentTile === opt.id ? 'active' : ''}`}
                    style={opt.fullWidth ? { gridColumn: '1 / -1', textAlign: 'center' } : undefined}
                    onClick={() => onTileChange(opt.id)}
                  >
                    {opt.name}
                  </div>
                ))}
              </div>

              <div className="sidepanel-section-title" style={{ marginTop: '20px' }}>2Dビジュアル設定</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px', background: 'var(--bg-tertiary)', borderRadius: '4px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12px' }}>
                  <input 
                    type="checkbox" 
                    checked={showHillshade}
                    onChange={(e) => onSaveShowHillshade && onSaveShowHillshade(e.target.checked)}
                  />
                  陰影起伏を描画する (Hillshade)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12px' }}>
                  <input 
                    type="checkbox" 
                    checked={showElevationColor}
                    onChange={(e) => onSaveShowElevationColor && onSaveShowElevationColor(e.target.checked)}
                  />
                  標高による色分けを描画する
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12px' }}>
                  <input 
                    type="checkbox" 
                    checked={show2DPeakLabels}
                    onChange={(e) => onSaveShow2DPeakLabels && onSaveShow2DPeakLabels(e.target.checked)}
                  />
                  山名ラベルを表示する
                </label>
                
                {showElevationColor && (
                  <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                        色分けプロファイル
                      </label>
                      <select
                        value={elevationColorConfigId}
                        onChange={(e) => onSaveElevationColorConfigId && onSaveElevationColorConfigId(e.target.value)}
                        className="text-input"
                        style={{ width: '100%', fontSize: '12px', padding: '4px' }}
                      >
                        {elevationColorConfigs.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {currentTile !== 'none' ? (
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>
                          <span>色分けの不透明度</span>
                          <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-primary)' }}>
                            {Math.round(elevationColorOpacity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={0.95}
                          step={0.05}
                          value={elevationColorOpacity}
                          onChange={(e) =>
                            onSaveElevationColorOpacity && onSaveElevationColorOpacity(parseFloat(e.target.value))
                          }
                          style={{ width: '100%', accentColor: 'var(--accent-primary)', cursor: 'pointer' }}
                        />
                      </div>
                    ) : (
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        ※ 背景なしモードでは色分けを不透明度 100% で描画します。
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        )}

        {activeTab === 'routes' && (
          <div>
            <div className="sidepanel-section-title">ルート管理</div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
              <button
                className="btn btn-primary"
                style={{ flex: 1, fontSize: '12px' }}
                onClick={() => onStartRouteCreation()}
              >
                + ルート作成
              </button>
              <label className="btn" style={{ flex: 1, fontSize: '12px', justifyContent: 'center' }}>
                GPX 読込
                <input
                  type="file"
                  accept=".gpx"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (event) => {
                        const content = event.target?.result as string;
                        if (content && onImportGPX) {
                          onImportGPX(content, file.name);
                        }
                      };
                      reader.readAsText(file);
                    }
                  }}
                />
              </label>
            </div>

            <div className="sidepanel-section-title">登録ルート ({routes.length})</div>
            {routes.length === 0 ? (
              <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                ルートがありません。「+ ルート作成」または「GPX 読込」から追加できます。
              </p>
            ) : (
              routes.map((r) => (
                <div
                  key={r.id}
                  onClick={() => onSelectRoute && onSelectRoute(r.id)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '8px',
                    borderRadius: 'var(--radius-sm)',
                    background: activeRouteId === r.id ? 'var(--bg-secondary)' : 'var(--bg-tertiary)',
                    border: activeRouteId === r.id ? '1px solid var(--accent-primary)' : '1px solid transparent',
                    marginBottom: '6px',
                    fontSize: '12px',
                    cursor: onSelectRoute ? 'pointer' : 'default',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <div style={{ color: r.color, fontWeight: 'bold' }}>● {r.name}</div>
                      {onEditRouteMeta && (
                        <button
                          className="btn"
                          style={{ padding: '2px 4px', background: 'transparent' }}
                          title="名前・色の編集"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditRouteMeta(r);
                          }}
                        >
                          ✏️
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        className="btn"
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleRouteVisibility(r.id);
                        }}
                      >
                        {r.visible ? '非表示' : '表示'}
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      {formatDistance(r.distance, unitSystem)} | +{formatElevation(r.elevationGain, unitSystem)} / -{formatElevation(r.elevationLoss, unitSystem)}
                    </div>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      {onExportGPX && (
                        <button
                          className="btn"
                          style={{ padding: '2px 6px', fontSize: '11px' }}
                          title="GPXファイルとして書き出す"
                          onClick={(e) => {
                            e.stopPropagation();
                            onExportGPX(r);
                          }}
                        >
                          <Download size={11} />
                          <span>GPX</span>
                        </button>
                      )}
                      {onEditRouteGeometry && (
                        <button
                          className="btn"
                          style={{ padding: '2px 6px', fontSize: '11px' }}
                          title="続きから作成"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (window.confirm('既存ルートから続きを作成しますか？ (既存のルートを編集状態にします)')) {
                              onEditRouteGeometry(r.id);
                            }
                          }}
                        >
                          継足し
                        </button>
                      )}
                      {onDeleteRoute && (
                        <button
                          className="btn"
                          style={{ padding: '2px 6px', fontSize: '11px', color: '#ff6b6b' }}
                          title="ルートを削除"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (window.confirm(`「${r.name}」を削除しますか？`)) {
                              onDeleteRoute(r.id);
                            }
                          }}
                        >
                          🗑️
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'bookmarks' && (
          <div>
            <div className="sidepanel-section-title">ブックマーク ({bookmarks.length})</div>
            {bookmarks.length === 0 ? (
              <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                ブックマークが登録されていません。地図上の右クリックから登録できます。
              </p>
            ) : (
              bookmarks.map((b, index) => (
                <div
                  key={b.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', index.toString())}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const sourceIndex = parseInt(e.dataTransfer.getData('text/plain'), 10);
                    if (sourceIndex === index || isNaN(sourceIndex) || !onReorderBookmarks) return;
                    const newBookmarks = [...bookmarks];
                    const [movedItem] = newBookmarks.splice(sourceIndex, 1);
                    newBookmarks.splice(index, 0, movedItem);
                    onReorderBookmarks(newBookmarks);
                  }}
                  className="tile-option-card"
                  style={{
                    textAlign: 'left',
                    marginBottom: '6px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    background: activeBookmarkId === b.id ? 'var(--bg-secondary)' : undefined,
                    border: activeBookmarkId === b.id ? '1px solid var(--accent-primary)' : '1px solid transparent',
                  }}
                  onClick={() => onSelectBookmark(b)}
                >
                  <div style={{ flex: 1, cursor: 'pointer' }}>
                    <div style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{b.name}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      {formatCoordPair(b.lat, b.lng, coordFormat, ', ')}
                      {b.elevation !== undefined && ` (${formatElevation(b.elevation, unitSystem)})`}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {onEditBookmark && (
                      <button
                        className="btn"
                        style={{ padding: '4px', background: 'transparent' }}
                        title="ブックマークを編集"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditBookmark(b);
                        }}
                      >
                        ✏️
                      </button>
                    )}
                    {onDeleteBookmark && (
                      <button
                        className="btn"
                        style={{ padding: '4px', color: '#ff6b6b', background: 'transparent' }}
                        title="ブックマークを削除"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (window.confirm(`「${b.name}」を削除しますか？`)) {
                            onDeleteBookmark(b.id);
                          }
                        }}
                      >
                        🗑️
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
