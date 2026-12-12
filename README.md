# DocStudio (Web)

DocStudio is a multitrack documentary video editor built with React, TypeScript, Vite, and Tailwind CSS.

## Features
- **Instant Batch Media Upload**: Import up to 1,000+ images at once using `URL.createObjectURL` + chunked IndexedDB persistence and LRU canvas image caching for lag-free timeline scrubbing and playback.
- **Multitrack Timeline**: Synchronized Video, Subtitles, Voice, Music, SFX, and Motion Graphics tracks with binary-search viewport culling, Table Mode, track mutes, split/duplicate/delete, and 60-step Undo/Redo.
- **Ken Burns Camera & 14 Transitions**: Per-clip keyframe zoom/pan, handheld shake, color grading, and transitions.
- **Animated Motion Graphics**: Stickman scenes, bar/line charts, animated number counters, schematic route maps, milestone timelines, lower thirds, chapter titles, and callout arrows.
- **Audio Mixer & Synthesizer**: Zero-lag Web Audio multitrack playback, 25 synthesized documentary SFX, 5 built-in music beds, automatic voice ducking curve, and headroom clipping guard.
- **Cloud MP4 Render & Live Downloads**: Submit full-resolution renders to the Railway cloud render server, track live progress percentages and ETAs inside **Settings → Cloud Renders & Downloads**, and download rendered MP4s anytime, or export locally in the browser.

## Development
```bash
npm install
npm run dev
```
Runs Vite on `0.0.0.0:3000`.
