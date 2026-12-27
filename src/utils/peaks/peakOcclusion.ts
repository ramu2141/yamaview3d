/** ワールド座標 (x, z) における地表のワールドY座標（elevationScale適用済み）を返す関数 */
export type WorldHeightSampler = (x: number, z: number) => number | null;

/**
 * カメラ位置 (camX, camY, camZ) から山頂・地点 (targetX, targetY, targetZ) への視線が、
 * 手前の山体や稜線によって遮られている（隠れている）かを判定する。
 *
 * 従来の等分割（24分割）では、遠方の山（17〜50km先）を判定する際に最初のサンプル点 (t=2/24) が
 * カメラの 1.4km〜4.2km 先になり、カメラ直近（0.5〜1.3km手前）にある富士山の火口縁や山体を
 * そのまま飛び越えて奥の山名ラベルを表示してしまう不具合があった。
 * これを防ぐため、カメラ直前（10m先）から各LODメッシュ解像度を下回る細かなメートル刻み（12m〜100m）で
 * 適応的にレイマーチングを行い、近景の火口縁・尾根から遠景の山脈まで漏れなく遮蔽を検出する。
 */
export function isOccludedByTerrain(
  camX: number,
  camY: number,
  camZ: number,
  targetX: number,
  targetY: number,
  targetZ: number,
  sampler: WorldHeightSampler | null,
  elevationScale: number = 1.0
): boolean {
  if (!sampler) return false;

  const dx = targetX - camX;
  const dy = targetY - camY;
  const dz = targetZ - camZ;
  const horizDist = Math.hypot(dx, dz);

  // 極近距離（35m未満）は遮蔽なしとみなす
  if (horizDist < 35) return false;

  // ターゲット自身の山頂メッシュセルによる自己遮蔽を避けるための終端クリアランス(m)。
  // Z14(約8mセル)域は25m、Z12(約32mセル)域は55m、Z10(約127mセル)域は140m手前まで検査する。
  const targetClearance =
    horizDist < 4000 ? 25 : horizDist < 16000 ? 55 : 140;
  const maxCheckDist = horizDist - targetClearance;
  if (maxCheckDist <= 10) return false;

  const invHoriz = 1 / horizDist;
  const dirX = dx * invHoriz;
  const dirZ = dz * invHoriz;
  const slopeY = dy * invHoriz;

  // WebGL三角形面と一致した重心補間に対する微小な数値誤差許容マージン
  const margin = 1.0 * elevationScale;

  let d = 10;
  while (d < maxCheckDist) {
    const sx = camX + dirX * d;
    const sz = camZ + dirZ * d;
    const terrainY = sampler(sx, sz);

    if (terrainY !== null) {
      const rayY = camY + slopeY * d;
      if (terrainY > rayY + margin) {
        return true;
      }
    }

    // カメラからの距離に応じて各LODメッシュ解像度（Z14 / Z12 / Z10）を跨がない刻み幅で前進する
    if (d < 2000) {
      d += 12;
    } else if (d < 8000) {
      d += 25;
    } else if (d < 20000) {
      d += 50;
    } else {
      d += 100;
    }
  }

  return false;
}
