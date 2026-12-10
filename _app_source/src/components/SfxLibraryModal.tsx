import { useState } from 'react';
import { Copy, ExternalLink, Plus, Search, Upload, Volume2, X } from 'lucide-react';
import type { FreesoundResult, SfxClip, SfxMetadata } from '../types/studio';

interface SfxLibraryModalProps {
  open: boolean;
  freesoundConfigured: boolean;
  sfxNames: string[];
  sfxMetadata: Record<string, SfxMetadata>;
  sfxClips: SfxClip[];
  playheadMs: number;
  disabled: boolean;
  onClose: () => void;
  onAuditionBuiltInOrLocal: (name: string) => void;
  onInsertSfxAtPlayhead: (name: string, durationMs?: number) => void;
  onLoadFreesoundItem: (item: FreesoundResult, insertAtPlayhead: boolean) => Promise<void>;
  onUploadCustomSfx: (
    files: FileList,
    customCredit?: { author: string; license: string }
  ) => Promise<void>;
}

export function SfxLibraryModal({
  open,
  freesoundConfigured,
  sfxNames,
  sfxMetadata,
  sfxClips,
  playheadMs,
  disabled,
  onClose,
  onAuditionBuiltInOrLocal,
  onInsertSfxAtPlayhead,
  onLoadFreesoundItem,
  onUploadCustomSfx,
}: SfxLibraryModalProps) {
  const [tab, setTab] = useState<'freesound' | 'upload' | 'credits'>(
    freesoundConfigured ? 'freesound' : 'upload'
  );
  const [query, setQuery] = useState<string>('');
  const [searching, setSearching] = useState<boolean>(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [searchError, setSearchError] = useState<string>('');
  const [results, setResults] = useState<FreesoundResult[]>([]);
  const [authorInput, setAuthorInput] = useState<string>('');
  const [licenseInput, setLicenseInput] = useState<string>('Royalty-free / Custom Upload');
  const [copiedCredits, setCopiedCredits] = useState<boolean>(false);

  if (!open) return null;

  const runSearch = async () => {
    const q = query.trim();
    if (!q || !freesoundConfigured) return;
    setSearching(true);
    setSearchError('');
    try {
      const resp = await fetch(`/api/sfx/freesound-search?q=${encodeURIComponent(q)}`);
      const data = (await resp.json()) as { results?: FreesoundResult[]; error?: string };
      if (!resp.ok) {
        throw new Error(data.error || `Search failed (${resp.status}).`);
      }
      setResults(data.results || []);
      if ((data.results || []).length === 0) {
        setSearchError('No matching sounds found on Freesound for that query.');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Freesound search failed.');
    } finally {
      setSearching(false);
    }
  };

  const usedNames = Array.from(new Set(sfxClips.map((c) => c.sfxName)));
  const allCreditNames = usedNames.length > 0 ? usedNames : sfxNames;

  const handleCopyCredits = async () => {
    const lines = allCreditNames.map((n) => {
      const m = sfxMetadata[n];
      return m ? `${n}: ${m.attribution}` : `${n}: Local / Studio SFX`;
    });
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedCredits(true);
      setTimeout(() => setCopiedCredits(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="flex max-h-[88vh] w-full max-w-[820px] flex-col rounded-[12px] border border-[#2a313c] bg-[#161a21] text-[#edf0f5] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2a313c] px-4 py-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-bold text-[#edf0f5]">
              Sound Library, Freesound &amp; Credits
            </h2>
            <div className="inline-flex rounded-[6px] bg-[#0d0f13] p-0.5">
              <button
                type="button"
                onClick={() => setTab('freesound')}
                className={`rounded-[5px] px-2.5 py-1 text-xs font-medium ${
                  tab === 'freesound' ? 'bg-[#1f252e] text-[#edf0f5]' : 'text-[#8d98a8]'
                }`}
              >
                Freesound API
              </button>
              <button
                type="button"
                onClick={() => setTab('upload')}
                className={`rounded-[5px] px-2.5 py-1 text-xs font-medium ${
                  tab === 'upload' ? 'bg-[#1f252e] text-[#edf0f5]' : 'text-[#8d98a8]'
                }`}
              >
                Upload &amp; Built-in
              </button>
              <button
                type="button"
                onClick={() => setTab('credits')}
                className={`rounded-[5px] px-2.5 py-1 text-xs font-medium ${
                  tab === 'credits' ? 'bg-[#1f252e] text-[#edf0f5]' : 'text-[#8d98a8]'
                }`}
              >
                Licences &amp; Credits ({allCreditNames.length})
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-[6px] border border-[#2a313c] bg-[#1f252e] p-1.5 text-[#8d98a8] hover:text-[#edf0f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'freesound' && (
            <div className="space-y-3">
              {!freesoundConfigured ? (
                <div className="space-y-2.5 rounded-[9px] border border-[#ffb224]/45 bg-[#2d2410] p-4 text-xs text-[#edf0f5]">
                  <p className="font-semibold text-[#ffb224]">
                    Freesound API key not configured
                  </p>
                  <p>
                    Legal Freesound API v2 search requires a free{' '}
                    <code className="rounded bg-[#0d0f13] px-1.5 py-0.5 text-[11px]">
                      FREESOUND_API_KEY
                    </code>{' '}
                    configured on the server via AI Studio <strong>Settings &gt; Secrets</strong>.
                    Keys stay strictly on the server and downloaded sounds are cached automatically.
                  </p>
                  <p className="text-[#8d98a8]">
                    Alternative ready right now: use the <strong>Upload &amp; Built-in</strong> tab
                    to load your own licensed sound files or insert built-in synth effects, plus use{' '}
                    <strong>AI Suggest SFX</strong> for Claude scene recommendations.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && runSearch()}
                      placeholder="Search Freesound e.g. camera shutter, paper rustle, subtle whoosh…"
                      className="flex-1 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] px-3 py-2 text-xs text-[#edf0f5]"
                    />
                    <button
                      type="button"
                      disabled={searching || !query.trim()}
                      onClick={runSearch}
                      className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#ffb224] bg-[#ffb224] px-3.5 py-2 text-xs font-bold text-[#1a1200] hover:bg-[#ffc14a] disabled:opacity-40"
                    >
                      <Search className="h-3.5 w-3.5" />
                      {searching ? 'Searching…' : 'Search'}
                    </button>
                  </div>

                  {searchError && <p className="text-xs text-[#ff8a6b]">{searchError}</p>}

                  <div className="space-y-2">
                    {results.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#2a313c] bg-[#0d0f13] p-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold text-[#edf0f5]">{item.name}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#8d98a8]">
                            <span className="font-mono-tabular">{item.durationSec}s</span>
                            <span>by {item.author}</span>
                            <span className="text-[#ffb224]">{item.licenseName}</span>
                            <a
                              href={item.pageUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-[#8d98a8] underline hover:text-[#edf0f5]"
                            >
                              Source <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={async () => {
                              setBusyId(item.id);
                              try {
                                await onLoadFreesoundItem(item, false);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-[11px] font-medium hover:border-[#8d98a8] disabled:opacity-40"
                          >
                            <Volume2 className="h-3 w-3" />
                            {busyId === item.id ? 'Loading…' : 'Preview & Cache'}
                          </button>
                          <button
                            type="button"
                            disabled={disabled || busyId === item.id}
                            onClick={async () => {
                              setBusyId(item.id);
                              try {
                                await onLoadFreesoundItem(item, true);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-[6px] border border-[#ffb224] bg-[#ffb224]/15 px-2.5 py-1 text-[11px] font-medium text-[#ffb224] hover:bg-[#ffb224]/25 disabled:opacity-40"
                          >
                            <Plus className="h-3 w-3" />
                            Add @ {(playheadMs / 1000).toFixed(1)}s
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'upload' && (
            <div className="space-y-4">
              <div className="rounded-[9px] border border-[#2a313c] bg-[#0d0f13] p-3.5 space-y-3">
                <div className="text-xs font-semibold text-[#edf0f5]">
                  Upload your own sound effects (with optional credit metadata)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="block text-[11px] text-[#8d98a8]">
                    Author / Source
                    <input
                      type="text"
                      value={authorInput}
                      onChange={(e) => setAuthorInput(e.target.value)}
                      placeholder="e.g. Studio Foley / Freesound author"
                      className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
                    />
                  </label>
                  <label className="block text-[11px] text-[#8d98a8]">
                    Licence
                    <input
                      type="text"
                      value={licenseInput}
                      onChange={(e) => setLicenseInput(e.target.value)}
                      placeholder="e.g. CC0 1.0 Public Domain / CC BY 4.0"
                      className="mt-1 block w-full rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1.5 text-xs text-[#edf0f5]"
                    />
                  </label>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 rounded-[7px] border border-[#ffb224] bg-[#ffb224]/15 px-3.5 py-2 text-xs font-medium text-[#ffb224] hover:bg-[#ffb224]/25">
                  <Upload className="h-3.5 w-3.5" />
                  Choose audio files (.wav, .mp3, .ogg)
                  <input
                    type="file"
                    accept="audio/*"
                    multiple
                    disabled={disabled}
                    onChange={async (e) => {
                      if (e.target.files?.length) {
                        await onUploadCustomSfx(e.target.files, {
                          author: authorInput.trim(),
                          license: licenseInput.trim(),
                        });
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#8d98a8] uppercase">
                  Available project sounds ({sfxNames.length})
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {sfxNames.map((name) => {
                    const meta = sfxMetadata[name];
                    return (
                      <div
                        key={name}
                        className="flex items-center justify-between gap-2 rounded-[7px] border border-[#2a313c] bg-[#0d0f13] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#edf0f5]">{name}</div>
                          <div className="truncate text-[10px] text-[#8d98a8]">
                            {meta ? meta.license : 'Local sound'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onAuditionBuiltInOrLocal(name)}
                            className="rounded-[5px] border border-[#2a313c] bg-[#1f252e] p-1.5 text-[#8d98a8] hover:text-[#edf0f5]"
                            title="Audition sound"
                          >
                            <Volume2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => onInsertSfxAtPlayhead(name)}
                            className="inline-flex items-center gap-1 rounded-[5px] border border-[#2a313c] bg-[#1f252e] px-2 py-1 text-[11px] hover:border-[#ffb224] hover:text-[#ffb224] disabled:opacity-40"
                          >
                            <Plus className="h-3 w-3" />
                            Insert
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'credits' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#8d98a8]">
                  Licence and attribution log for sounds in this documentary:
                </span>
                <button
                  type="button"
                  onClick={handleCopyCredits}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#2a313c] bg-[#1f252e] px-2.5 py-1 text-xs font-medium hover:border-[#ffb224]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedCredits ? 'Copied!' : 'Copy credits'}
                </button>
              </div>

              <div className="space-y-2">
                {allCreditNames.map((name) => {
                  const meta = sfxMetadata[name];
                  const count = sfxClips.filter((c) => c.sfxName === name).length;
                  return (
                    <div
                      key={name}
                      className="rounded-[8px] border border-[#2a313c] bg-[#0d0f13] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#edf0f5]">{name}</span>
                        <span className="font-mono-tabular text-[11px] text-[#8d98a8]">
                          Used {count}× on timeline
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-[#ffb224]">
                        {meta?.license || 'Local / Unknown Licence'} ·{' '}
                        {meta?.author || 'User Upload'}
                      </div>
                      <div className="mt-1 text-[11px] text-[#8d98a8]">
                        {meta?.attribution || `Uploaded locally (${name})`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
