import rawPeaksData from './japanMajorPeaks.json';

export interface PeakInfo {
  id: string;
  name: string;
  lat: number;
  lng: number;
  elevation: number; // m
  /** 日本百名山・主要山岳フラグ（重なり回避時に優先表示） */
  prominent?: boolean;
}

export type PeakSortOrder = 'north' | 'elevation';

/**
 * 外部JSONファイル (src/data/japanMajorPeaks.json) から読み込んだ主要山岳データ一覧。
 */
export const JAPAN_MAJOR_PEAKS: PeakInfo[] = rawPeaksData;

/** 検索文字列を正規化する（空白・全角半角括弧の揺れを吸収） */
export function normalizePeakQuery(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s　()（）]/g, '');
}

/**
 * ジャンプダイアログ等の山岳選択用に、内蔵JSON山岳データを絞り込み・並び替えする。
 */
export function filterAndSortMajorPeaks(
  query: string,
  sort: PeakSortOrder = 'north',
  prominentOnly: boolean = false,
  source: PeakInfo[] = JAPAN_MAJOR_PEAKS
): PeakInfo[] {
  const q = normalizePeakQuery(query);
  const matched = source.filter((pk) => {
    if (prominentOnly && !pk.prominent) return false;
    if (!q) return true;
    return normalizePeakQuery(pk.name).includes(q);
  });

  if (sort === 'elevation') {
    return [...matched].sort((a, b) => b.elevation - a.elevation);
  }
  return matched;
}
