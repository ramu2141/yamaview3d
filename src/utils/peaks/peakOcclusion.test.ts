import { describe, it, expect } from 'vitest';
import { isOccludedByTerrain } from './peakOcclusion';

describe('isOccludedByTerrain', () => {
  it('富士山の東側火口縁付近（1.3km手前）から西側を見たとき、富士山本体に隠れる天子山地・南アルプス前衛（16km〜44km先）がすべて遮蔽判定(true)され、剣ヶ峰自身は表示(false)されること', () => {
    // 剣ヶ峰を (0, -1300) 標高3776m、東火口縁を (0, -500) 標高3710m とする断面モデル
    // カメラは東側斜面 (0, 0) 地表3600m + 対地高度80m = camY 3680m
    const sampler = (x: number, z: number): number | null => {
      // 東火口縁 (z = -500) のリッジ
      const distEastRim = Math.hypot(x, z - -500);
      const eastRimH = Math.max(1000, 3710 - distEastRim * 0.22);

      // 剣ヶ峰・西火口縁 (z = -1300) の円錐山体
      const distKengamine = Math.hypot(x, z - -1300);
      const westRimH = Math.max(1000, 3776 - distKengamine * 0.35);

      // 火口底（z = -900 付近）の窪みを表現しつつ両火口縁の高さを取る
      return Math.max(eastRimH, westRimH);
    };

    const camX = 0;
    const camZ = 0;
    const camGround = sampler(camX, camZ)!; // 3600m
    expect(camGround).toBeLessThan(3680);
    const camY = 3680;

    // 44km奥の白剥山 (2238m) -> 手前の富士山（0.5km〜1.3km先）に隠れるため true
    expect(isOccludedByTerrain(camX, camY, camZ, 0, 2238, -44000, sampler, 1.0)).toBe(true);

    // 19.4km奥の毛無山 (1964m) -> 手前の富士山に隠れるため true
    expect(isOccludedByTerrain(camX, camY, camZ, 0, 1964, -19400, sampler, 1.0)).toBe(true);

    // 17km奥の桑木山 (1470m)・雨ヶ岳 (1772m) -> 従来の24分割(t=2/24=1.42km)で漏れていたケースも確実に true
    expect(isOccludedByTerrain(camX, camY, camZ, 0, 1470, -17000, sampler, 1.0)).toBe(true);
    expect(isOccludedByTerrain(camX, camY, camZ, 0, 1772, -16600, sampler, 1.0)).toBe(true);

    // 手前の剣ヶ峰自身 (z = -1300, y = 3776 + 1.5) -> 東火口縁(3710m)より高く視線が通るため false
    expect(isOccludedByTerrain(camX, camY, camZ, 0, 3777.5, -1300, sampler, 1.0)).toBe(false);
  });

  it('手前（4km先）に富士山がある中距離視点からも、背後35km先の低い山が遮蔽判定(true)され、富士山山頂自身は非遮蔽(false)となること', () => {
    // カメラ (0, 2200, 0): 地表1376m の上空、4km北 (z = -4000) に標高3776mの富士山
    const sampler = (x: number, z: number): number | null => {
      const distFromFuji = Math.hypot(x, z - -4000);
      return Math.max(1000, 3776 - distFromFuji * 0.6);
    };

    expect(isOccludedByTerrain(0, 2200, 0, 0, 2238, -35000, sampler, 1.0)).toBe(true);
    expect(isOccludedByTerrain(0, 2200, 0, 0, 3777.5, -4000, sampler, 1.0)).toBe(false);
  });

  it('手前の火口縁・尾根のわずか400m奥にあるやや低いピークも遮蔽判定(true)されること', () => {
    const sampler = (_x: number, z: number): number | null => {
      if (Math.abs(z - -3000) < 80) return 3755;
      if (Math.abs(z - -3400) < 80) return 3734;
      return 2500;
    };

    expect(isOccludedByTerrain(0, 2800, 0, 0, 3734, -3400, sampler, 1.0)).toBe(true);
  });

  it('登山者目線（対地高度2m）で一様な登り斜面から山頂を見上げた際、自己斜面で誤って遮蔽判定されない(false)こと', () => {
    // 勾配 0.45（約24°）の一様な登り斜面、2km先に標高2900mの山頂
    const sampler = (_x: number, z: number): number | null => {
      return 2000 + Math.max(0, -z) * 0.45;
    };
    const camY = 2000 + 2; // 地表2000m + 対地高度2m
    const summitY = 2900 + 1.5;

    expect(isOccludedByTerrain(0, camY, 0, 0, summitY, -2000, sampler, 1.0)).toBe(false);
  });

  it('手前の低い尾根越しに奥の高い山頂が見えている場合は非遮蔽(false)となること', () => {
    const sampler = (_x: number, z: number): number | null => {
      if (Math.abs(z - -5000) < 500) return 1800;
      return 1200;
    };

    expect(isOccludedByTerrain(0, 1500, 0, 0, 3180, -20000, sampler, 1.0)).toBe(false);
  });
});
