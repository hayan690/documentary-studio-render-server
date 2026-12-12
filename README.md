# DocStudio (Documentary Studio for Android)

DocStudio is a native Android (Kotlin + Jetpack Compose) documentary video editor rewritten from `hayan690/documentary-studio-render-server`.

## Features

- **Home & Project Management**: Import media bundles from `.zip`, create empty projects, continue the active sample/saved project, manage Room-persisted local projects, export/import `.avmproj.zip` archives, and restore auto-backups or crash-recovery checkpoints.
- **Multitrack Timeline**: Fixed-center-playhead scrollable timeline across 6 tracks (Video, Subtitles, Voiceover with waveform, Background Music with waveform, SFX, and Motion Graphics), plus track muting, zoom, clip table view, 60-step Undo/Redo, Copy/Paste, Split, Duplicate, and millisecond-precision timing nudge.
- **Real-Time Canvas Preview**: Renders 14 transition effects, 12 camera motion presets + custom focus/zoom keyframes + handheld shake, non-destructive color/crop/vignette adjustments, styled/animated/karaoke subtitles, and 8 animated motion graphic templates (including Stickman scenes, charts, counters, schematic route maps, milestone timelines, lower thirds, chapter titles, and callout arrows).
- **Audio Engine**: 25 locally synthesized documentary SFX and 5 built-in music beds, custom audio file decoding via `MediaCodec`, voiceover auto-ducking, clip normalization, and headroom clipping detection with auto-fix.
- **Smart Match & Rename**: Numbered prompt matching against filenames, manual prompt/cue pairing, timeline reordering, and ZIP export with `match-report.csv`.
- **Cloud Render & Offline Export**: Connects directly to the Documentary Studio Render Server (`https://documentary-studio-render-server-production.up.railway.app` or a custom server URL) with cookie session / bearer token support, SHA-256 asset deduplication, job polling, history/retry/delete, and MP4 downloads—plus an offline on-device H.264 + AAC MP4 exporter (`MediaCodec` + `MediaMuxer`).

## Notes & Known Limitations

- Media picking uses Android's zero-permission Photo Picker and Storage Access Framework (SAF).
- Server-side AI prompt matching / Freesound search endpoints require server configuration if enabled on a custom render server and are not bundled as local AI models.
