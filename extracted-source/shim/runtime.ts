/* ---- /api/* requests are answered inside the page ---- */
const realFetch = window.fetch.bind(window);
const be32 = (d: DataView, o: number) => d.getUint32(o);
function boxes(d: DataView, start: number, end: number) {
  const out: { type: string; start: number; end: number }[] = [];
  for (let o = start; o + 8 <= end; ) {
    let size = be32(d, o); const type = String.fromCharCode(d.getUint8(o + 4), d.getUint8(o + 5), d.getUint8(o + 6), d.getUint8(o + 7));
    if (size === 1) size = Number(d.getBigUint64(o + 8)); if (size === 0) size = end - o; if (size < 8) break;
    out.push({ type, start: o, end: Math.min(end, o + size) }); o += size;
  }
  return out;
}
const find = (d: DataView, b: { start: number; end: number }, skip: number, type: string) => boxes(d, b.start + skip, b.end).find((x) => x.type === type);
async function inspectMp4(blob: Blob) {
  const d = new DataView(await blob.arrayBuffer());
  const top = boxes(d, 0, d.byteLength), moov = top.find((b) => b.type === 'moov');
  if (!moov) throw new Error('The exported file has no movie header.');
  const info: Record<string, any> = {};
  for (const trak of boxes(d, moov.start + 8, moov.end).filter((b) => b.type === 'trak')) {
    const mdia = find(d, trak, 8, 'mdia')!, mdhd = find(d, mdia, 8, 'mdhd')!, hdlr = find(d, mdia, 8, 'hdlr')!;
    const kind = String.fromCharCode(...[16, 17, 18, 19].map((i) => d.getUint8(hdlr.start + i)));
    const stbl = find(d, find(d, mdia, 8, 'minf')!, 8, 'stbl')!, ts = be32(d, mdhd.start + 20);
    const stts = find(d, stbl, 8, 'stts')!, stsz = find(d, stbl, 8, 'stsz')!, stsd = find(d, stbl, 8, 'stsd')!;
    let ticks = 0, count = 0; const n = be32(d, stts.start + 12);
    for (let i = 0; i < n; i++) { const c = be32(d, stts.start + 16 + i * 8), t = be32(d, stts.start + 20 + i * 8); count += c; ticks += c * t; }
    const samples = be32(d, stsz.start + 16); let bytes = 0; const fixed = be32(d, stsz.start + 12);
    for (let i = 0; i < samples; i++) bytes += fixed || be32(d, stsz.start + 20 + i * 4);
    const entry = stsd.start + 16, durationMs = Math.round((ticks * 1000) / ts);
    info[kind] = { durationMs, count, bitrateKbps: Math.round((bytes * 8) / Math.max(1, durationMs)), fourcc: String.fromCharCode(...[4, 5, 6, 7].map((i) => d.getUint8(entry + i))),
      width: d.getUint16(entry + 32), height: d.getUint16(entry + 34), channels: d.getUint16(entry + 24), sampleRate: d.getUint16(entry + 32) };
  }
  const v = info.vide; if (!v) throw new Error('Exported file has no video stream.');
  const a = info.soun, fps = Math.round((v.count / (v.durationMs / 1000)) * 1000) / 1000;
  const diff = a ? v.durationMs - a.durationMs : 0, tol = Math.ceil(1000 / fps) + 15;
  return {
    sizeBytes: blob.size, formatDurationMs: Math.max(v.durationMs, a?.durationMs || 0),
    video: { codec: v.fourcc === 'avc1' ? 'h264' : v.fourcc, profile: '', width: v.width, height: v.height, fpsStr: String(fps), fps, frameCount: v.count, startTimeMs: 0, durationMs: v.durationMs, bitrateKbps: v.bitrateKbps },
    audio: a ? { codec: a.fourcc === 'mp4a' ? 'aac' : a.fourcc, sampleRate: a.sampleRate, channels: a.channels, startTimeMs: 0, durationMs: a.durationMs, bitrateKbps: a.bitrateKbps } : null,
    avStartOffsetMs: 0, avDurationDiffMs: diff, syncStatus: Math.abs(diff) <= tol ? 'exact' : 'warning',
  };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  let u: URL; try { u = new URL(raw, location.href); } catch { return realFetch(input, init); }
  if (u.origin !== location.origin || !u.pathname.startsWith('/api/')) return realFetch(input, init);
  try {
    if (u.pathname === '/api/export/inspect-mp4') return json(200, await inspectMp4(init?.body as Blob));
    if (u.pathname.startsWith('/api/export/session')) return json(501, { error: 'Server export is not available here. This device needs a browser with video encoding (Chrome or Edge).' });
    if (u.pathname === '/api/health') return json(200, { ok: true, freesoundConfigured: false });
    return json(404, { error: 'Not available in this build.' });
  } catch (e: any) { return json(500, { error: e?.message || 'Request failed.' }); }
};

/* ---- file saves go through the page's downloads permission ---- */
const OK = new Set('gif png jpg jpeg webp mp4 webm mov txt json md docx pptx epub csv ttf html svg pdf xlsx zip fig'.split(' '));
const click = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
  const name = this.getAttribute('download');
  if (name === null || !this.href.startsWith('blob:') || !(window as any).claude?.use) return click.call(this);
  (async () => {
    try {
      const dl = await (window as any).claude.use('downloads');
      if (!dl) throw new Error('unavailable');
      const data = await (await realFetch(this.href)).blob();
      const ext = (name.split('.').pop() || '').toLowerCase();
      await dl.save({ filename: OK.has(ext) ? name : name + '.txt', data });
    } catch (e: any) {
      if (e?.code !== 'declined') alert('Could not save the file: ' + (e?.message || e?.code || 'unknown error'));
    }
  })();
};
