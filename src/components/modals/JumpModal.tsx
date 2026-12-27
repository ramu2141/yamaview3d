import React, { useState, useRef, useEffect, useMemo } from 'react';
import { X, Search, MapPin, Navigation, Mountain } from 'lucide-react';
import { Bookmark, CoordFormat, SearchResult, UnitSystem } from '../../types';
import {
  JAPAN_MAJOR_PEAKS,
  PeakSortOrder,
  filterAndSortMajorPeaks,
} from '../../data/japanMajorPeaks';
import { formatCoordPair, formatElevation } from '../../utils/format/unitFormatter';
import { searchGSIAddress, enrichSearchResultsLocation, parseDMSCoordinate } from '../../utils/search/gsiSearch';
import './JumpModal.css';

interface JumpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onJump: (lat: number, lng: number) => void;
  bookmarks: Bookmark[];
  coordFormat?: CoordFormat;
  unitSystem?: UnitSystem;
}

type JumpTab = 'search' | 'peaks' | 'coord' | 'bookmark';

export const JumpModal: React.FC<JumpModalProps> = ({
  isOpen,
  onClose,
  onJump,
  bookmarks,
  coordFormat = 'dms',
  unitSystem = 'metric',
}) => {
  const [activeTab, setActiveTab] = useState<JumpTab>('search');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchSeqRef = useRef<number>(0);

  // 主要山岳データ（JSON）選択タブ用ステート
  const [peakFilter, setPeakFilter] = useState<string>('');
  const [peakSort, setPeakSort] = useState<PeakSortOrder>('north');
  const [prominentOnly, setProminentOnly] = useState<boolean>(false);

  // Coord Input State
  const [latInput, setLatInput] = useState<string>('');
  const [lngInput, setLngInput] = useState<string>('');
  const [coordError, setCoordError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      // モーダルを閉じた際は実行中の所在地補完をキャンセルする
      searchSeqRef.current += 1;
    }
  }, [isOpen]);

  const filteredPeaks = useMemo(
    () => filterAndSortMajorPeaks(peakFilter, peakSort, prominentOnly),
    [peakFilter, peakSort, prominentOnly]
  );

  if (!isOpen) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

    const seq = ++searchSeqRef.current;
    setIsSearching(true);
    setSearchError(null);
    try {
      const results = await searchGSIAddress(searchQuery);
      if (seq !== searchSeqRef.current) return;
      setSearchResults(results);
      setHasSearched(true);

      // バックグラウンドで都道府県・市区町村名を補完表示する
      enrichSearchResultsLocation(
        results,
        (updated) => {
          if (seq === searchSeqRef.current) {
            setSearchResults(updated);
          }
        },
        () => seq !== searchSeqRef.current
      );
    } catch (err) {
      if (seq !== searchSeqRef.current) return;
      setSearchResults([]);
      setHasSearched(true);
      setSearchError(
        err instanceof Error
          ? `検索に失敗しました: ${err.message}`
          : '検索中に通信エラーが発生しました。ネットワーク接続を確認してください。'
      );
    } finally {
      if (seq === searchSeqRef.current) {
        setIsSearching(false);
      }
    }
  };

  const handleCoordJump = () => {
    const lat = parseDMSCoordinate(latInput);
    const lng = parseDMSCoordinate(lngInput);

    if (lat === null || lng === null || isNaN(lat) || isNaN(lng)) {
      setCoordError('有効な緯度・経度を入力してください（例: 35.3606 / 35°21\'38"N）');
      return;
    }

    setCoordError(null);
    onJump(lat, lng);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="jump-modal glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>🔍 ジャンプ (位置検索・移動)</span>
          <button className="modal-close-btn" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </div>

        <div className="modal-tabs">
          <button
            type="button"
            className={`modal-tab ${activeTab === 'search' ? 'active' : ''}`}
            onClick={() => setActiveTab('search')}
          >
            地名検索
          </button>
          <button
            type="button"
            className={`modal-tab ${activeTab === 'peaks' ? 'active' : ''}`}
            onClick={() => setActiveTab('peaks')}
          >
            山岳データ
          </button>
          <button
            type="button"
            className={`modal-tab ${activeTab === 'coord' ? 'active' : ''}`}
            onClick={() => setActiveTab('coord')}
          >
            緯度経度指定
          </button>
          <button
            type="button"
            className={`modal-tab ${activeTab === 'bookmark' ? 'active' : ''}`}
            onClick={() => setActiveTab('bookmark')}
          >
            ブックマーク
          </button>
        </div>

        <div className="modal-body">
          {activeTab === 'search' && (
            <div>
              <form onSubmit={handleSearch} style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                <input
                  type="text"
                  className="input-field"
                  placeholder="山名・地名・住所を入力 (例: 富士山, 槍ヶ岳)"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  autoFocus
                />
                <button type="submit" className="btn btn-primary" disabled={isSearching}>
                  <Search size={15} />
                  <span>検索</span>
                </button>
              </form>

              {isSearching && <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>検索中...</p>}

              {!isSearching && searchError && (
                <p style={{ fontSize: '12px', color: 'var(--accent-danger)', marginBottom: '8px' }}>
                  {searchError}
                </p>
              )}

              {!isSearching && !searchError && hasSearched && searchResults.length === 0 && (
                <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  「{searchQuery.trim()}」に一致する地名・住所が見つかりませんでした。
                </p>
              )}

              <div className="search-results-list">
                {searchResults.map((res, i) => (
                  <div
                    key={`${res.title}-${res.lat}-${res.lng}-${i}`}
                    className="search-result-item"
                    onClick={() => {
                      onJump(res.lat, res.lng);
                      onClose();
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                      <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{res.title}</span>
                      {res.location && (
                        <span style={{ fontSize: '11px', color: 'var(--accent-primary)' }}>
                          {res.location}
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', flexShrink: 0, marginLeft: '8px' }}>
                      {formatCoordPair(res.lat, res.lng, coordFormat, ', ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'peaks' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <input
                type="text"
                className="input-field"
                placeholder="山名で絞り込み (例: 富士山, 穂高, 八ヶ岳, 筑波...)"
                value={peakFilter}
                onChange={(e) => setPeakFilter(e.target.value)}
                autoFocus
              />

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px',
                  fontSize: '11.5px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn"
                    style={{
                      padding: '3px 8px',
                      fontSize: '11px',
                      borderColor: peakSort === 'north' ? 'var(--accent-primary)' : 'var(--border-color)',
                      color: peakSort === 'north' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      background: peakSort === 'north' ? 'var(--accent-glow)' : 'var(--bg-tertiary)',
                    }}
                    onClick={() => setPeakSort('north')}
                  >
                    北から順
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{
                      padding: '3px 8px',
                      fontSize: '11px',
                      borderColor: peakSort === 'elevation' ? 'var(--accent-primary)' : 'var(--border-color)',
                      color: peakSort === 'elevation' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      background: peakSort === 'elevation' ? 'var(--accent-glow)' : 'var(--bg-tertiary)',
                    }}
                    onClick={() => setPeakSort('elevation')}
                  >
                    標高順
                  </button>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      marginLeft: '4px',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={prominentOnly}
                      onChange={(e) => setProminentOnly(e.target.checked)}
                    />
                    <span>主要峰のみ</span>
                  </label>
                </div>

                <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                  {filteredPeaks.length} / {JAPAN_MAJOR_PEAKS.length} 座
                </span>
              </div>

              <div className="search-results-list" style={{ maxHeight: '230px' }}>
                {filteredPeaks.length === 0 ? (
                  <p style={{ fontSize: '13px', color: 'var(--text-muted)', padding: '8px 0' }}>
                    条件に一致する山岳が見つかりませんでした。
                  </p>
                ) : (
                  filteredPeaks.map((pk) => (
                    <div
                      key={pk.id}
                      className="search-result-item"
                      onClick={() => {
                        onJump(pk.lat, pk.lng);
                        onClose();
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <Mountain size={14} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{pk.name}</span>
                        {pk.prominent && (
                          <span
                            style={{
                              fontSize: '10px',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              background: 'var(--accent-glow)',
                              color: 'var(--accent-primary)',
                              fontWeight: 600,
                              flexShrink: 0,
                            }}
                          >
                            主要峰
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'flex-end',
                          gap: '1px',
                          flexShrink: 0,
                          marginLeft: '8px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '12px',
                            fontWeight: 700,
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          {formatElevation(pk.elevation, unitSystem)}
                        </span>
                        <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                          {formatCoordPair(pk.lat, pk.lng, coordFormat, ', ')}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'coord' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>緯度 (Latitude):</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="35.3606 または 35°21'38.16&quot; N"
                  value={latInput}
                  onChange={(e) => setLatInput(e.target.value)}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>経度 (Longitude):</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="138.7274 または 138°43'38.64&quot; E"
                  value={lngInput}
                  onChange={(e) => setLngInput(e.target.value)}
                />
              </div>

              {coordError && <p style={{ fontSize: '12px', color: 'var(--accent-danger)' }}>{coordError}</p>}

              <button className="btn btn-primary" onClick={handleCoordJump} style={{ marginTop: '8px' }} type="button">
                <Navigation size={15} />
                <span>指定位置へジャンプ</span>
              </button>
            </div>
          )}

          {activeTab === 'bookmark' && (
            <div className="search-results-list">
              {bookmarks.length === 0 ? (
                <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>ブックマークがありません。</p>
              ) : (
                bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="search-result-item"
                    onClick={() => {
                      onJump(bm.lat, bm.lng);
                      onClose();
                    }}
                  >
                    <span style={{ fontWeight: '600', color: 'var(--text-primary)', display: 'flex', alignItems: 'center' }}>
                      <MapPin size={13} style={{ marginRight: '6px', flexShrink: 0 }} color="var(--accent-primary)" />
                      <span>{bm.name}</span>
                    </span>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '1px', marginLeft: '8px' }}>
                      {bm.elevation !== undefined && (
                        <span style={{ fontSize: '11.5px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--accent-primary)' }}>
                          {formatElevation(bm.elevation, unitSystem)}
                        </span>
                      )}
                      <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                        {formatCoordPair(bm.lat, bm.lng, coordFormat, ', ')}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
