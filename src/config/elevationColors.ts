export interface ElevationColorStop {
  elevation: number;
  color: [number, number, number]; // RGB
}

export interface ElevationColorConfig {
  id: string;
  name: string;
  stops: ElevationColorStop[];
}

/**
 * 標高に応じたカラーパレットの設定。
 * 将来的にユーザーが設定画面等で切り替え・カスタマイズできるよう、配列で定義します。
 */
export const elevationColorConfigs: ElevationColorConfig[] = [
  {
    id: 'default',
    name: '標準（緑〜茶〜白）',
    stops: [
      { elevation: 0, color: [160, 216, 175] },      // 平野部 (薄緑)
      { elevation: 500, color: [224, 218, 160] },    // 低山 (黄緑)
      { elevation: 1500, color: [210, 180, 140] },   // 中腹 (薄茶)
      { elevation: 2500, color: [160, 120, 90] },    // 高山 (こげ茶)
      { elevation: 3000, color: [220, 220, 220] },   // 森林限界以上 (グレー白)
      { elevation: 3500, color: [255, 255, 255] },   // 山頂 (白)
    ],
  },
  {
    id: 'heatmap',
    name: 'ヒートマップ風（青〜緑〜赤）',
    stops: [
      { elevation: 0, color: [0, 0, 255] },
      { elevation: 500, color: [0, 255, 255] },
      { elevation: 1000, color: [0, 255, 0] },
      { elevation: 2000, color: [255, 255, 0] },
      { elevation: 3000, color: [255, 0, 0] },
    ],
  }
];

export const defaultElevationColorConfig = elevationColorConfigs[0];
