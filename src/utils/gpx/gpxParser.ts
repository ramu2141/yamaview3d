import { TrackRoute, RoutePoint } from '../../types';
import { calculateHorizontalDistance } from '../measure/measureUtil';
import { saveTextFile } from '../file/saveFile';

/**
 * GPX XML 文字列を解析し TrackRoute オブジェクトを構築
 */
export function parseGPX(gpxContent: string, fileName?: string): TrackRoute | null {
  if (!gpxContent || typeof gpxContent !== 'string') return null;

  try {
    let name = fileName || 'インポートルート';
    const points: RoutePoint[] = [];

    // DOMParser または RegEx パース (環境互換性)
    if (typeof DOMParser !== 'undefined') {
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(gpxContent, 'application/xml');
      const parserError = xmlDoc.querySelector('parsererror');

      if (!parserError) {
        const nameEl = xmlDoc.querySelector('trk > name, rte > name, name');
        if (nameEl && nameEl.textContent) {
          name = nameEl.textContent.trim();
        }

        const trkPoints = Array.from(xmlDoc.querySelectorAll('trkpt, rtept'));
        trkPoints.forEach((pt) => {
          const lat = parseFloat(pt.getAttribute('lat') || '0');
          const lng = parseFloat(pt.getAttribute('lon') || '0');
          const eleEl = pt.querySelector('ele');
          const elevation = eleEl && eleEl.textContent ? parseFloat(eleEl.textContent) : undefined;

          if (!isNaN(lat) && !isNaN(lng)) {
            points.push({ lat, lng, elevation });
          }
        });
      }
    }

    // RegEx フォールバック (DOMParser 不可のテスト環境やエラー時)
    if (points.length === 0) {
      const nameMatch = gpxContent.match(/<name>(.*?)<\/name>/i);
      if (nameMatch) {
        name = unescapeXml(nameMatch[1].trim());
      }

      const ptRegex = /<(?:trkpt|rtept)\s+lat=["']([^"']+)["']\s+lon=["']([^"']+)["'][^>]*>(?:[\s\S]*?<ele>([^<]+)<\/ele>)?/gi;
      let match: RegExpExecArray | null;

      while ((match = ptRegex.exec(gpxContent)) !== null) {
        const lat = parseFloat(match[1]);
        const lng = parseFloat(match[2]);
        const elevation = match[3] ? parseFloat(match[3]) : undefined;

        if (!isNaN(lat) && !isNaN(lng)) {
          points.push({ lat, lng, elevation });
        }
      }
    }

    if (points.length === 0) return null;

    return createTrackRoute(name, points);
  } catch {
    return null;
  }
}

/**
 * ノードポイント配列から TrackRoute オブジェクトを生成 (総距離・累積標高の算出)
 */
export function createTrackRoute(name: string, points: RoutePoint[], color: string = '#38bdf8'): TrackRoute {
  let distance = 0;
  let elevationGain = 0;
  let elevationLoss = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];

    distance += calculateHorizontalDistance(p1.lat, p1.lng, p2.lat, p2.lng);

    if (p1.elevation !== undefined && p2.elevation !== undefined) {
      const diff = p2.elevation - p1.elevation;
      if (diff > 0) {
        elevationGain += diff;
      } else {
        elevationLoss += Math.abs(diff);
      }
    }
  }

  return {
    id: `route-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    name,
    color,
    visible: true,
    points,
    distance,
    elevationGain,
    elevationLoss,
  };
}

/**
 * ルートのポイント配列からバウンディングボックスおよび中心座標を計算する。
 */
export function computeRouteBounds(points: RoutePoint[]): {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
  centerLat: number;
  centerLng: number;
} | null {
  if (!points || points.length === 0) return null;

  let minLat = points[0].lat;
  let maxLat = points[0].lat;
  let minLng = points[0].lng;
  let maxLng = points[0].lng;

  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  return {
    minLng,
    minLat,
    maxLng,
    maxLat,
    centerLat: (minLat + maxLat) / 2,
    centerLng: (minLng + maxLng) / 2,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(str: string): string {
  return str
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

/**
 * TrackRoute オブジェクトを GPX 1.1 形式の XML 文字列に変換する。
 */
export function exportToGPX(route: TrackRoute): string {
  const escapedName = escapeXml(route.name || 'ルート');
  const trkpts = route.points
    .map((pt) => {
      const lat = pt.lat.toFixed(6);
      const lon = pt.lng.toFixed(6);
      if (typeof pt.elevation === 'number' && !isNaN(pt.elevation)) {
        return `      <trkpt lat="${lat}" lon="${lon}">\n        <ele>${pt.elevation.toFixed(1)}</ele>\n      </trkpt>`;
      }
      return `      <trkpt lat="${lat}" lon="${lon}" />`;
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="YamaView3D" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <trk>',
    `    <name>${escapedName}</name>`,
    '    <trkseg>',
    trkpts,
    '    </trkseg>',
    '  </trk>',
    '</gpx>',
    '',
  ].join('\n');
}

/**
 * TrackRoute を GPX ファイルとして保存する（Tauri実行時はネイティブ保存ダイアログ、ブラウザ実行時はダウンロード）。
 */
export async function downloadRouteAsGPX(route: TrackRoute): Promise<void> {
  const gpxContent = exportToGPX(route);
  const safeBaseName = (route.name || 'route').replace(/[\\/:*?"<>|]/g, '_').trim() || 'route';
  const fileName = safeBaseName.toLowerCase().endsWith('.gpx') ? safeBaseName : `${safeBaseName}.gpx`;

  try {
    await saveTextFile({
      suggestedName: fileName,
      content: gpxContent,
      mimeType: 'application/gpx+xml',
      description: 'GPX Track File',
      extension: 'gpx',
    });
  } catch (err) {
    console.error('Failed to save GPX file', err);
    if (typeof window !== 'undefined') {
      window.alert(
        err instanceof Error
          ? `GPXファイルの保存に失敗しました: ${err.message}`
          : 'GPXファイルの保存に失敗しました。'
      );
    }
  }
}
