import { SearchResult } from '../../types';
import { resolveMuniCode, reverseGeocodeMuni, startsWithPrefecture } from './gsiMuni';

const GSI_ADDRESS_SEARCH_URL = 'https://msearch.gsi.go.jp/address-search/AddressSearch';

/**
 * 国土地理院の地名・住所検索APIを呼び出し、候補一覧を返す。
 * 通信失敗またはHTTPエラー時は例外を送出する。
 */
export async function searchGSIAddress(query: string): Promise<SearchResult[]> {
  if (!query.trim()) return [];

  const encodedQuery = encodeURIComponent(query.trim());
  const url = `${GSI_ADDRESS_SEARCH_URL}?q=${encodedQuery}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`地名検索APIエラー (HTTP ${res.status})`);
  }

  const data = await res.json();
  if (!Array.isArray(data)) return [];

  return data
    .filter((item) => item.geometry && Array.isArray(item.geometry.coordinates) && item.properties?.title)
    .map((item) => {
      const rawCode = item.properties.addressCode ? String(item.properties.addressCode).trim() : undefined;
      return {
        title: String(item.properties.title),
        lng: Number(item.geometry.coordinates[0]),
        lat: Number(item.geometry.coordinates[1]),
        ...(rawCode ? { addressCode: rawCode } : {}),
      };
    })
    .filter((item) => !isNaN(item.lat) && !isNaN(item.lng));
}

/**
 * 検索結果リストに対し、都道府県・市区町村名が欠けている候補の所在地を非同期で補完する。
 * 解決できた候補から順次 onUpdate コールバックで更新リストを通知する。
 */
export async function enrichSearchResultsLocation(
  results: SearchResult[],
  onUpdate: (updated: SearchResult[]) => void,
  isCancelled: () => boolean = () => false,
  maxItems: number = 30
): Promise<void> {
  if (results.length === 0) return;

  const working = results.map((r) => ({ ...r }));
  const targets: number[] = [];

  for (let i = 0; i < Math.min(working.length, maxItems); i++) {
    const item = working[i];
    if (!item.location && !startsWithPrefecture(item.title)) {
      targets.push(i);
    }
  }

  if (targets.length === 0) return;

  const CONCURRENCY = 5;
  let cursor = 0;

  const worker = async () => {
    while (cursor < targets.length) {
      if (isCancelled()) return;
      const idx = targets[cursor++];
      const item = working[idx];

      let loc: string | undefined;
      if (item.addressCode) {
        loc = await resolveMuniCode(item.addressCode);
      }
      if (!loc && !isCancelled()) {
        loc = await reverseGeocodeMuni(item.lat, item.lng);
      }

      if (loc && !isCancelled()) {
        working[idx] = { ...item, location: loc };
        onUpdate([...working]);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker()));
}

/**
 * 60進数文字列 (度分秒: 35°21'38"N, 138°43'38"E や 35 21 38 など) を10進数に変換
 */
export function parseDMSCoordinate(input: string): number | null {
  const clean = input.trim();
  if (!clean) return null;

  // 10進数でパース可能な場合
  const num = parseFloat(clean);
  if (!isNaN(num) && /^-?\d+(\.\d+)?$/.test(clean)) {
    return num;
  }

  // 60進数の正規表現 (例: 35°21'38.16" N / 35 21 38.16 N)
  const dmsRegex = /^(\d+)[°\s]+(\d+)['\s]+(\d+(?:\.\d+)?)["\s]*([NSEWnsew])?$/;
  const match = clean.match(dmsRegex);
  if (match) {
    const deg = parseFloat(match[1]);
    const min = parseFloat(match[2]);
    const sec = parseFloat(match[3]);
    const dir = match[4]?.toUpperCase();

    let dec = deg + min / 60 + sec / 3600;
    if (dir === 'S' || dir === 'W') {
      dec = -dec;
    }
    return dec;
  }

  return null;
}
