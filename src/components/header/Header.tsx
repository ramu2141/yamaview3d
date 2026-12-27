import React from 'react';
import { Search, Settings, PanelRightClose, PanelRight } from 'lucide-react';
import { AppMode } from '../../types';
import './Header.css';

interface HeaderProps {
  mode: AppMode;
  onModeChange: (mode: AppMode) => void;
  onOpenJumpModal: () => void;
  onOpenSettingsModal: () => void;
  isSidePanelOpen: boolean;
  onToggleSidePanel: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  mode,
  onModeChange,
  onOpenJumpModal,
  onOpenSettingsModal,
  isSidePanelOpen,
  onToggleSidePanel,
}) => {
  return (
    <header className="app-header glass-panel">
      <div className="header-brand">
        <div className="header-logo">
          <img src="/icon.png" alt="YamaView3D" className="header-logo-icon" />
          <span className="header-logo-text">
            YamaView<span className="header-logo-accent">3D</span>
          </span>
        </div>
      </div>

      <div className="header-modes">
        <button
          className={`mode-tab ${mode === '2D' ? 'active' : ''}`}
          onClick={() => onModeChange('2D')}
        >
          2D
        </button>
        <button
          className={`mode-tab ${mode === '3D' ? 'active' : ''}`}
          onClick={() => onModeChange('3D')}
        >
          3D
        </button>
        <button
          className={`mode-tab ${mode === 'PROFILE' ? 'active' : ''}`}
          onClick={() => onModeChange('PROFILE')}
        >
          断面図
        </button>
      </div>

      <div className="header-actions">
        <button className="btn" onClick={onOpenJumpModal} title="ジャンプ (地名・主要山岳・座標・ブックマーク)">
          <Search size={15} />
          <span>ジャンプ</span>
        </button>
        <button className="btn" onClick={onOpenSettingsModal} title="設定">
          <Settings size={15} />
          <span>設定</span>
        </button>
        <button className="btn" onClick={onToggleSidePanel} title="サイドパネル切り替え">
          {isSidePanelOpen ? <PanelRightClose size={16} /> : <PanelRight size={16} />}
        </button>
      </div>
    </header>
  );
};
