<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="public/logo-light.png">
    <img alt="YamaView3D" src="public/logo-dark.png" width="340">
  </picture>
</p>

# YamaView3D

**YamaView3D** は、現代的な GPU レンダリングとモダン UI で設計した **次世代 2D/3D 山岳地形表示・登山ルート解析アプリケーション** である。

Tauri v2（Rust + React / TypeScript）、MapLibre GL JS、Three.js を採用し、国土地理院の標高タイル（DEM）からリアルタイムに陰影起伏・標高段彩・3D山岳展望・山座同定（山名ラベル）を描画する。

---

## 主な機能

### 1. 2D 地形図ビュー
- **多彩な背景レイヤー**: 国土地理院（標準地図・淡色地図・全国最新写真）、OpenStreetMap、および背景地図なしの「標高色分け・陰影のみ」モードをワンクリック切替。
- **リアルタイム標高段彩・陰影起伏（Hillshade）**: 国土地理院 PNG 標高タイルから動的に標高色分けと陰影を生成・重畳。不透明度や色分けプロファイルも変更可能。
- **山名ラベル表示**: 内蔵の主要山岳データ（JSON）と OpenStreetMap（Overpass API）を組み合わせた山頂ラベル表示。
- **計測・ブックマーク・ルート作成**: 右クリックメニューから2点間の水平距離・3D直線距離・標高差・方位角・傾斜角を即座に計測。クリック操作による登山ルート作成にも対応。

### 2. 3D 山岳地形ビュー（山座同定・展望シミュレーション・ドローン飛行）
- **マルチLOD 3D地形メッシュ**: 注視点周辺の高精細メッシュ（Z14: 約10m）から遠景（Z12 / Z10）までシームレスに描画。
- **山座同定（3D山名ラベル & 地形遮蔽判定）**: 最大 50 km 圏内の山名・標高ラベルを投影。手前の山体や稜線に隠れた山は幾何学的レイマーチングにより自動的に非表示化される。表示量は3段階（少なめ / 標準 / すべて）から選択可能。
- **一人称視点（ドローン自由飛行） & オービット視点**: 対地高度（AGL: 10m〜1000m プリセットまたはホイール無段階調整）を維持したまま水平飛行や見回しが可能。望遠（FOV 20°）から広角（100°）まで自在にズームできる。
- **太陽光シミュレーション・大気フォグ**: 朝・昼・夕・北西光源プリセットや任意の方位角・仰角ライティング、遠景の霞み（フォグ）をリアルタイム調整。

### 3. 標高断面図 & 2D/3D 双方向カーソル同期
- **ルート統計算出**: 水平距離・沿面距離・累積標高（上り / 下り）・最高 / 最低標高・区間傾斜角を自動計算。
- **2D / 3D 双方向ホバー同期**: 断面図上のマウスホバー位置が 2D 地図または 3D 地形上の発光ビーコンと連動し、逆に 2D / 3D 上のルートをなぞると断面図のカーソルが追従する。

### 4. ジャンプ検索・GPX入出力・テーマ切替
- **4種類のジャンプ移動**: 国土地理院 地名検索API（都道府県・市区町村名補完付き）、内蔵山岳データ一覧（オフライン対応・標高順/北から順ソート）、緯度経度指定（60進数 DMS / 10進数）、保存ブックマーク。
- **GPX 1.1 インポート / エクスポート & ZIPバックアップ**: GPXファイルの読み込み・ルート全体への自動フォーカス、GPX書き出し、設定・保存地点JSONとルート座標CSVを分割格納した軽量ZIPバックアップ・復元に対応。
- **ダーク / ライト / OS連動テーマ**: OSのカラースキーム設定への自動追従、またはダーク／ライトの手動切替に対応。

---

## 3D ビューの基本操作（一人称視点モード）

| 操作 | 動作 |
| :--- | :--- |
| **左ドラッグ** | 視点の見回し（方位・仰角の回転） |
| **右ドラッグ / 中ドラッグ** | 対地高度を保ったまま水平パン移動 |
| **W / A / S / D** または **矢印キー** | ドローン水平飛行（前後左右） |
| **マウスホイール** または **Q / E（PageDown / PageUp）** | 対地高度（地表からの高さ）の昇降 |
| **Shift キー併用** | 高速移動（3倍速） |
| **Ctrl + マウスホイール** | 画角（FOV: 望遠 ⇔ 広角）の変更 |

---

## ダウンロード・インストール

[GitHub Releases](https://github.com/ramu2141/yamaview3d/releases) ページから各OS向けのパッケージをダウンロードできる。

### Linux 版（動作確認済み）
- **Ubuntu / Debian / Linux Mint 系（`.deb` 推奨）**:
  ```bash
  sudo apt install ./YamaView3D_1.0.0_amd64.deb
  ```
- **AppImage 版（`.AppImage`）**:
  ```bash
  chmod +x YamaView3D_1.0.0_amd64.AppImage
  ./YamaView3D_1.0.0_amd64.AppImage
  ```
  > ※ Ubuntu 24.04 以降で AppImage が起動しない場合は `sudo apt install libfuse2t64` を実行して FUSE ライブラリを導入すること。Wayland + 一部 GPU 環境で描画が不安定な場合は `WEBKIT_DISABLE_DMABUF_RENDERER=1 ./YamaView3D_*.AppImage` を試行すること。

### Windows 版（⚠️ Experimental / 実機未検証）
- `.msi` または `*-setup.exe` インストーラを GitHub Actions により自動生成して添付しているが、**現時点では Windows 実機での検証を行っていないテストビルド（Experimental）** である。動作報告や不具合があれば [Issues](https://github.com/ramu2141/yamaview3d/issues) まで報告されたい。

---

## ソースコードからの開発・ビルド手順

### 必要環境
- **Node.js** 20 以上 / `npm`
- **Rust** ツールチェーン（`rustup` / `cargo`）
- **Linux (Ubuntu / Debian) のシステム依存パッケージ**:
  ```bash
  sudo apt-get update
  sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf
  ```

### コマンド一覧
```bash
# 依存パッケージのインストール
npm install

# 単体テストの実行
npm test

# フロントエンド（ブラウザ）開発サーバー起動
npm run dev

# Tauri デスクトップアプリの開発起動
npm run tauri dev

# リリース用デスクトップパッケージのビルド（src-tauri/target/release/bundle/ に出力）
npm run tauri build
```

---

## データ出典・クレジット

本アプリケーションは以下の公開地理空間データ・APIを利用している。各提供元の利用規約に従って利用すること。

- **国土地理院**: [地理院タイル一覧](https://maps.gsi.go.jp/development/ichiran.html)（標準地図・淡色地図・全国最新写真・標高タイル DEM5A/DEM10B）、国土地理院 地名検索API・逆ジオコーディングAPI
- **OpenStreetMap**: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)（ODbL） / Overpass API

---

## ライセンス

[MIT License](./LICENSE) — Copyright (c) 2026 [ramu2141](https://github.com/ramu2141)
