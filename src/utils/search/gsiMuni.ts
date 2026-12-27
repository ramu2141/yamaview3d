/**
 * 国土地理院の自治体コード変換マスター (muni.js) および逆ジオコーディングAPI (LonLatToAddress) を用いて、
 * 自治体コードまたは緯度・経度から「都道府県名 市区町村名」を解決するユーティリティ。
 */

const GSI_MUNI_JS_URL = 'https://maps.gsi.go.jp/js/muni.js';
const GSI_REVERSE_GEOCODE_URL = 'https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress';

const PREFECTURE_NAMES: Record<string, string> = {
  '01': '北海道', '02': '青森県', '03': '岩手県', '04': '宮城県', '05': '秋田県',
  '06': '山形県', '07': '福島県', '08': '茨城県', '09': '栃木県', '10': '群馬県',
  '11': '埼玉県', '12': '千葉県', '13': '東京都', '14': '神奈川県', '15': '新潟県',
  '16': '富山県', '17': '石川県', '18': '福井県', '19': '山梨県', '20': '長野県',
  '21': '岐阜県', '22': '静岡県', '23': '愛知県', '24': '三重県', '25': '滋賀県',
  '26': '京都府', '27': '大阪府', '28': '兵庫県', '29': '奈良県', '30': '和歌山県',
  '31': '鳥取県', '32': '島根県', '33': '岡山県', '34': '広島県', '35': '山口県',
  '36': '徳島県', '37': '香川県', '38': '愛媛県', '39': '高知県', '40': '福岡県',
  '41': '佐賀県', '42': '長崎県', '43': '熊本県', '44': '大分県', '45': '宮崎県',
  '46': '鹿児島県', '47': '沖縄県',
};

const ALL_PREF_LIST = Object.values(PREFECTURE_NAMES);

let muniTableCache: Map<string, string> | null = null;
let muniLoadingPromise: Promise<Map<string, string>> | null = null;

const reverseGeocodeCache = new Map<string, string>();
const MAX_REVERSE_CACHE = 500;

/**
 * muni.js 形式のテキストから「5桁自治体コード -> "都道府県 市区町村"」のMapを生成する。
 */
export function parseMuniJsContent(text: string): Map<string, string> {
  const map = new Map<string, string>();
  const regex = /GSI\.MUNI_ARRAY\[["'](\d+)["']\]\s*=\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const rawKey = match[1];
    const parts = match[2].split(',');
    if (parts.length >= 4) {
      const prefName = parts[1].trim();
      const cityName = parts[3].replace(/[\s\u3000]+/g, '').trim();
      const label = cityName ? `${prefName} ${cityName}` : prefName;
      const paddedKey = rawKey.padStart(5, '0');
      const unpaddedKey = String(Number(rawKey));
      map.set(paddedKey, label);
      map.set(unpaddedKey, label);
    }
  }
  return map;
}

async function getMuniTable(): Promise<Map<string, string>> {
  if (muniTableCache) return muniTableCache;
  if (muniLoadingPromise) return muniLoadingPromise;

  muniLoadingPromise = (async () => {
    try {
      const res = await fetch(GSI_MUNI_JS_URL);
      if (!res.ok) return new Map<string, string>();
      const text = await res.text();
      const parsed = parseMuniJsContent(text);
      if (parsed.size > 0) {
        muniTableCache = parsed;
      }
      return parsed;
    } catch {
      return new Map<string, string>();
    } finally {
      muniLoadingPromise = null;
    }
  })();

  return muniLoadingPromise;
}

/**
 * 文字列が都道府県名から始まっているかどうかを判定する。
 */
export function startsWithPrefecture(title: string): boolean {
  return ALL_PREF_LIST.some((pref) => title.startsWith(pref));
}

/**
 * 5桁（または先頭0省略4桁）の自治体コードから「都道府県 市区町村」文字列を返す。
 */
export async function resolveMuniCode(muniCd?: string | null): Promise<string | undefined> {
  if (!muniCd) return undefined;
  const clean = muniCd.trim();
  if (!/^\d{4,6}$/.test(clean)) return undefined;

  const code5 = clean.slice(0, 5).padStart(5, '0');
  const table = await getMuniTable();
  const hit = table.get(code5) || table.get(String(Number(code5)));
  if (hit) return hit;

  const prefCode = code5.slice(0, 2);
  return PREFECTURE_NAMES[prefCode];
}

/**
 * 緯度・経度から逆ジオコーディングAPI経由で「都道府県 市区町村」を取得する。
 */
export async function reverseGeocodeMuni(lat: number, lng: number): Promise<string | undefined> {
  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (reverseGeocodeCache.has(cacheKey)) {
    const val = reverseGeocodeCache.get(cacheKey)!;
    return val || undefined;
  }

  try {
    const url = `${GSI_REVERSE_GEOCODE_URL}?lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}`;
    const res = await fetch(url);
    if (!res.ok) return undefined;
    const data = await res.json();
    const muniCd: string | undefined = data?.results?.muniCd;
    const resolved = await resolveMuniCode(muniCd);

    if (reverseGeocodeCache.size >= MAX_REVERSE_CACHE) {
      const oldest = reverseGeocodeCache.keys().next().value;
      if (oldest !== undefined) reverseGeocodeCache.delete(oldest);
    }
    reverseGeocodeCache.set(cacheKey, resolved || '');
    return resolved;
  } catch {
    return undefined;
  }
}
