import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseDMSCoordinate, searchGSIAddress, enrichSearchResultsLocation } from './gsiSearch';
import { parseMuniJsContent, startsWithPrefecture } from './gsiMuni';

describe('parseDMSCoordinate', () => {
  it('10進数文字列を正しく数値に変換すること', () => {
    expect(parseDMSCoordinate('35.3606')).toBe(35.3606);
    expect(parseDMSCoordinate('138.7274')).toBe(138.7274);
    expect(parseDMSCoordinate('-122.4194')).toBe(-122.4194);
  });

  it('度分秒 (DMS) 形式を10進数に正しく変換すること', () => {
    // 35°21'36" N = 35 + 21/60 + 36/3600 = 35 + 0.35 + 0.01 = 35.36
    const res = parseDMSCoordinate(`35°21'36" N`);
    expect(res).toBeCloseTo(35.36, 4);
  });

  it('不正な文字列の場合に null を返すこと', () => {
    expect(parseDMSCoordinate('invalid_coord')).toBeNull();
  });
});

describe('searchGSIAddress', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('国土地理院の AddressSearch エンドポイントを呼び出して結果をパースすること', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [
        {
          geometry: { coordinates: [138.7274, 35.3606], type: 'Point' },
          type: 'Feature',
          properties: { title: '富士山' },
        },
      ],
    } as Response);

    const results = await searchGSIAddress('富士山');
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://msearch.gsi.go.jp/address-search/AddressSearch?q=%E5%AF%8C%E5%A3%AB%E5%B1%B1'
    );
    expect(results).toEqual([{ title: '富士山', lat: 35.3606, lng: 138.7274 }]);
  });

  it('HTTPエラー時に例外を送出すること', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
    } as Response);

    await expect(searchGSIAddress('槍ヶ岳')).rejects.toThrow('HTTP 500');
  });
});

describe('gsiMuni & enrichSearchResultsLocation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('muni.js 形式のデータから自治体コード（先頭0有無両方）を解決できること', () => {
    const sample = `
      GSI.MUNI_ARRAY["13308"] = '13,東京都,13308,西多摩郡　奥多摩町';
      GSI.MUNI_ARRAY["8220"] = '8,茨城県,8220,つくば市';
    `;
    const map = parseMuniJsContent(sample);
    expect(map.get('13308')).toBe('東京都 西多摩郡奥多摩町');
    expect(map.get('08220')).toBe('茨城県 つくば市');
    expect(map.get('8220')).toBe('茨城県 つくば市');
    expect(startsWithPrefecture('東京都西多摩郡奥多摩町')).toBe(true);
    expect(startsWithPrefecture('鷹ノ巣山')).toBe(false);
  });

  it('都道府県名を含まない検索結果に逆ジオコーディングで所在地を補完すること', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('muni.js')) {
        return {
          ok: true,
          text: async () => `GSI.MUNI_ARRAY["13308"] = '13,東京都,13308,西多摩郡 奥多摩町';`,
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({ results: { muniCd: '13308', lv01Nm: '日原' } }),
      } as Response;
    });

    const updates: string[] = [];
    await enrichSearchResultsLocation(
      [{ title: '鷹ノ巣山', lat: 35.8297, lng: 139.0125 }],
      (updated) => {
        if (updated[0].location) updates.push(updated[0].location);
      }
    );
    expect(updates).toContain('東京都 西多摩郡奥多摩町');
  });
});
