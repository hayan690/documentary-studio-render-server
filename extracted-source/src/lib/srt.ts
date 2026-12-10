import type { Cue, ImageAsset, ParsedPrompt } from '../types/studio';

export const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
};

let cueUid = 1;
export function nextCueId(): string {
  return `cue_${Date.now()}_${cueUid++}`;
}

export function extOf(name: string): string {
  return (name.split('.').pop() || '').toLowerCase();
}

export function baseOf(name: string): string {
  return name.split('/').pop() || name;
}

export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

export function pad(n: number, width = 3): string {
  return String(n).padStart(width, '0');
}

export function msFromTimestamp(raw: string): number {
  const m = raw.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return NaN;
  const msPart = (m[4] + '000').slice(0, 3);
  return (+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000 + +msPart;
}

export function parseSrt(text: string): Cue[] {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split('\n');
      const idx = lines.findIndex((l) => l.includes('-->'));
      if (idx < 0) return null;
      const [a, b] = lines[idx].split('-->');
      const startMs = msFromTimestamp(a || '');
      const endMs = msFromTimestamp(b || '');
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
      return {
        id: nextCueId(),
        startMs,
        endMs,
        text: lines
          .slice(idx + 1)
          .join(' ')
          .replace(/<[^>]+>|\{[^}]+\}/g, '')
          .trim(),
      };
    })
    .filter((c): c is Cue => Boolean(c && c.endMs > c.startMs))
    .sort((a, b) => a.startMs - b.startMs);
}

export function parsePrompts(text: string): ParsedPrompt[] {
  const cleaned = text.replace(/^\uFEFF/, '').replace(/\r/g, '').trim();
  if (!cleaned) return [];
  const head =
    /^\s*(?:(?:prompt|scene|image|img)\s*#?\s*(\d{1,4})\s*[.):\-–]?|#?(\d{1,3})\s*[.):\-–](?=\s|$))\s*(.*)$/i;
  const lines = cleaned.split('\n');
  const out: ParsedPrompt[] = [];
  if (head.test(lines[0])) {
    for (const line of lines) {
      const m = line.match(head);
      if (m) {
        out.push({ n: +(m[1] || m[2]), text: m[3] });
      } else if (out.length && line.trim()) {
        out[out.length - 1].text += ' ' + line.trim();
      }
    }
    return out;
  }
  const parts = /\n\s*\n/.test(cleaned) ? cleaned.split(/\n\s*\n/) : lines;
  return parts
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t, i) => ({ n: i + 1, text: t }));
}

export function formatStampMs(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  return `${pad(Math.floor(safeMs / 3600000), 2)}-${pad(Math.floor(safeMs / 60000) % 60, 2)}-${pad(
    Math.floor(safeMs / 1000) % 60,
    2
  )}-${pad(safeMs % 1000)}`;
}

export function formatRulerTime(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const mins = Math.floor(safeMs / 60000);
  const secs = Math.floor((safeMs % 60000) / 1000);
  const rem = safeMs % 1000;
  return `${pad(mins, 2)}:${pad(secs, 2)}.${pad(Math.floor(rem / 10), 2)}`;
}

export function formatSecDisplay(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  return (safeMs / 1000).toFixed(safeMs % 10 === 0 ? 2 : 3);
}

export function getOrderedMatchedImages(images: ImageAsset[], cues: Cue[]): ImageAsset[] {
  return images
    .filter((m) => m.cue !== null && Boolean(cues[m.cue - 1]))
    .sort(
      (a, b) =>
        (a.cue || 0) - (b.cue || 0) ||
        (a.prompt || 0) - (b.prompt || 0) ||
        naturalCompare(a.name, b.name)
    );
}

export function computeRenamedFilenames(images: ImageAsset[], cues: Cue[]): Map<string, string> {
  const names = new Map<string, string>();
  getOrderedMatchedImages(images, cues).forEach((m, i) => {
    const ext = extOf(m.name) in MIME_BY_EXT ? extOf(m.name) : 'png';
    const cueStartMs = cues[(m.cue as number) - 1].startMs;
    const promptPart = m.prompt ? `_P${pad(m.prompt)}` : '';
    names.set(
      m.id,
      `${pad(i + 1)}${promptPart}_SRT${pad(m.cue as number)}_${formatStampMs(cueStartMs)}.${ext}`
    );
  });

  let unmatchedCounter = 0;
  images.forEach((m) => {
    if (!names.has(m.id)) {
      const safeBase = baseOf(m.name).replace(/[^\p{L}\p{N}. _-]/gu, '_');
      names.set(m.id, `unmatched_${pad(++unmatchedCounter)}_${safeBase}`);
    }
  });
  return names;
}

export function formatSrtTimestamp(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const hrs = Math.floor(safeMs / 3600000);
  const mins = Math.floor((safeMs % 3600000) / 60000);
  const secs = Math.floor((safeMs % 60000) / 1000);
  const rem = safeMs % 1000;
  return `${pad(hrs, 2)}:${pad(mins, 2)}:${pad(secs, 2)},${pad(rem, 3)}`;
}

export function exportSrt(cues: Cue[]): string {
  const sorted = cues.slice().sort((a, b) => a.startMs - b.startMs);
  return sorted
    .map(
      (c, i) =>
        `${i + 1}\n${formatSrtTimestamp(c.startMs)} --> ${formatSrtTimestamp(c.endMs)}\n${c.text.trim()}`
    )
    .join('\n\n');
}

export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@]/.test(str)) {
    str = "'" + str;
  }
  return '"' + str.replace(/"/g, '""') + '"';
}
