import React, { useState } from 'react';
import { X, BookmarkPlus } from 'lucide-react';
import { Bookmark, BookmarkCategory, CoordFormat, UnitSystem } from '../../types';
import { BOOKMARK_CATEGORIES, normalizeBookmarkCategory } from '../../config/mapSettings';
import { formatCoordPair, formatElevation } from '../../utils/format/unitFormatter';
import './JumpModal.css';

interface BookmarkModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (b: Bookmark) => void;
  location?: { lat: number; lng: number; elevation?: number | null } | null;
  initialData?: Bookmark; // 編集用の初期データ
  unitSystem?: UnitSystem;
  coordFormat?: CoordFormat;
}

export const BookmarkModal: React.FC<BookmarkModalProps> = ({
  isOpen,
  onClose,
  onSave,
  location,
  initialData,
  unitSystem = 'metric',
  coordFormat = 'dms',
}) => {
  const [name, setName] = useState<string>('');
  const [category, setCategory] = useState<BookmarkCategory>('peak');
  const [note, setNote] = useState<string>('');

  React.useEffect(() => {
    if (isOpen) {
      if (initialData) {
        setName(initialData.name);
        setCategory(normalizeBookmarkCategory(initialData.category) || 'peak');
        setNote(initialData.note || '');
      } else {
        setName('');
        setCategory('peak');
        setNote('');
      }
    }
  }, [isOpen, initialData]);

  if (!isOpen) return null;

  // 編集モードなら initialData の位置、新規作成なら location
  const displayLocation = initialData || location;
  if (!displayLocation) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const newBookmark: Bookmark = {
      id: initialData ? initialData.id : `bm-${Date.now()}`,
      name: name.trim(),
      lat: displayLocation.lat,
      lng: displayLocation.lng,
      elevation: displayLocation.elevation ?? undefined,
      category,
      note: note.trim() || undefined,
      createdAt: initialData ? initialData.createdAt : new Date().toISOString(),
    };

    onSave(newBookmark);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="jump-modal glass-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BookmarkPlus size={18} color="var(--accent-primary)" />
            {initialData ? 'ブックマーク編集' : 'ブックマーク登録'}
          </span>
          <button className="modal-close-btn" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <div>
            <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>地点名称:</label>
            <input
              type="text"
              className="input-field"
              placeholder="例: 富士山頂, 登山口"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div>
            <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>カテゴリ:</label>
            <select
              className="input-field"
              value={category}
              onChange={(e) => setCategory(e.target.value as BookmarkCategory)}
            >
              {BOOKMARK_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>メモ:</label>
            <textarea
              className="input-field"
              style={{ height: '60px', resize: 'none' }}
              placeholder="メモを入力..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            位置: {formatCoordPair(displayLocation.lat, displayLocation.lng, coordFormat, ', ')}
            {displayLocation.elevation !== undefined &&
              displayLocation.elevation !== null &&
              ` (${formatElevation(displayLocation.elevation, unitSystem)})`}
          </div>

          <button type="submit" className="btn btn-primary" style={{ marginTop: '8px' }}>
            保存
          </button>
        </form>
      </div>
    </div>
  );
};
