import React, { useState } from 'react';
import { VideoClip, ZOOM_MOTION_OPTIONS } from '../../types/studio';
import { LabeledSlider } from './StudioSheetContainer';
import { buildPresetKeyframes } from '../../engine/frameRenderer';

interface CameraSheetProps {
  clip: VideoClip;
  defaultMotion: string;
  onUpdate: (updated: VideoClip) => void;
}

export const CameraSheet: React.FC<CameraSheetProps> = ({
  clip,
  defaultMotion,
  onUpdate,
}) => {
  const [tab, setTab] = useState<0 | 1>(0); // 0 = Motion, 1 = Adjustments
  const adj = clip.adjustments || {
    cropX: 0,
    cropY: 0,
    scale: 1,
    rotationDeg: 0,
    opacity: 1,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    temperature: 0,
    sharpness: 0,
    blur: 0,
    vignette: 0,
  };

  const kfs =
    clip.cameraKeyframes && clip.cameraKeyframes.length >= 2
      ? clip.cameraKeyframes
      : buildPresetKeyframes(clip.cameraMode || defaultMotion, 0);

  const startKf = kfs[0];
  const endKf = kfs[kfs.length - 1];

  return (
    <div className="space-y-4">
      {/* Segmented Tab Bar */}
      <div className="grid grid-cols-2 gap-2 p-1 bg-slate-900 rounded-xl border border-slate-800">
        <button
          onClick={() => setTab(0)}
          className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
            tab === 0
              ? 'bg-amber-500 text-slate-950 shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Camera Motion
        </button>
        <button
          onClick={() => setTab(1)}
          className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
            tab === 1
              ? 'bg-amber-500 text-slate-950 shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          Image Adjustments
        </button>
      </div>

      {tab === 0 ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-400 tracking-wider">
              PRESET CAMERA MOTION
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <button
                onClick={() =>
                  onUpdate({
                    ...clip,
                    cameraMode: null,
                    cameraKeyframes: null,
                    manualCamera: false,
                  })
                }
                className={`p-2.5 rounded-xl border text-left text-xs font-medium transition-all ${
                  clip.cameraMode === null || clip.cameraMode === undefined
                    ? 'bg-amber-500/15 border-amber-500 text-amber-200'
                    : 'bg-[#181E2C] border-slate-800 text-slate-300 hover:bg-slate-800/80'
                }`}
              >
                Project Default
              </button>
              {ZOOM_MOTION_OPTIONS.map((zm) => {
                const active = clip.cameraMode === zm.id;
                return (
                  <button
                    key={zm.id}
                    onClick={() =>
                      onUpdate({
                        ...clip,
                        cameraMode: zm.id,
                        cameraKeyframes: buildPresetKeyframes(zm.id, 0),
                        manualCamera: true,
                      })
                    }
                    className={`p-2.5 rounded-xl border text-left text-xs font-medium transition-all ${
                      active
                        ? 'bg-amber-500/15 border-amber-500 text-amber-200'
                        : 'bg-[#181E2C] border-slate-800 text-slate-300 hover:bg-slate-800/80'
                    }`}
                  >
                    {zm.label}
                  </button>
                );
              })}
            </div>
          </div>

          <LabeledSlider
            label="Handheld camera shake"
            valueLabel={`${Math.round((clip.cameraShake || 0) * 100)}%`}
            value={clip.cameraShake || 0}
            min={0}
            max={1}
            step={0.05}
            onChange={(val) => onUpdate({ ...clip, cameraShake: val, manualCamera: true })}
          />

          <div className="space-y-3 pt-2 border-t border-slate-800/80">
            <div className="text-[11px] font-bold text-slate-400 tracking-wider">
              CUSTOM KEYFRAME FOCUS & ZOOM
            </div>
            <LabeledSlider
              label="Start Zoom"
              valueLabel={`${Math.round(startKf.zoom * 100)}%`}
              value={startKf.zoom}
              min={0.8}
              max={2.0}
              step={0.05}
              onChange={(z) => {
                const next = kfs.map((k, idx) => (idx === 0 ? { ...k, zoom: z } : k));
                onUpdate({ ...clip, cameraMode: 'custom', cameraKeyframes: next, manualCamera: true });
              }}
            />
            <LabeledSlider
              label="End Zoom"
              valueLabel={`${Math.round(endKf.zoom * 100)}%`}
              value={endKf.zoom}
              min={0.8}
              max={2.0}
              step={0.05}
              onChange={(z) => {
                const next = kfs.map((k, idx) => (idx === kfs.length - 1 ? { ...k, zoom: z } : k));
                onUpdate({ ...clip, cameraMode: 'custom', cameraKeyframes: next, manualCamera: true });
              }}
            />
            <LabeledSlider
              label="End Pan X"
              valueLabel={`${Math.round(endKf.x * 100)}%`}
              value={endKf.x}
              min={0}
              max={1}
              step={0.02}
              onChange={(x) => {
                const next = kfs.map((k, idx) => (idx === kfs.length - 1 ? { ...k, x } : k));
                onUpdate({ ...clip, cameraMode: 'custom', cameraKeyframes: next, manualCamera: true });
              }}
            />
            <LabeledSlider
              label="End Pan Y"
              valueLabel={`${Math.round(endKf.y * 100)}%`}
              value={endKf.y}
              min={0}
              max={1}
              step={0.02}
              onChange={(y) => {
                const next = kfs.map((k, idx) => (idx === kfs.length - 1 ? { ...k, y } : k));
                onUpdate({ ...clip, cameraMode: 'custom', cameraKeyframes: next, manualCamera: true });
              }}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className="flex items-center justify-between pb-1 border-b border-slate-800">
            <span className="text-xs text-slate-400">Non-destructive adjustments</span>
            <button
              onClick={() => onUpdate({ ...clip, adjustments: null })}
              className="text-xs text-amber-400 hover:text-amber-300 font-semibold"
            >
              Restore original
            </button>
          </div>

          <LabeledSlider
            label="Scale"
            valueLabel={`${Math.round(adj.scale * 100)}%`}
            value={adj.scale}
            min={0.5}
            max={2.5}
            step={0.05}
            onChange={(scale) => onUpdate({ ...clip, adjustments: { ...adj, scale } })}
          />
          <LabeledSlider
            label="Rotate"
            valueLabel={`${Math.round(adj.rotationDeg)}°`}
            value={adj.rotationDeg}
            min={-180}
            max={180}
            step={1}
            onChange={(rotationDeg) => onUpdate({ ...clip, adjustments: { ...adj, rotationDeg } })}
          />
          <LabeledSlider
            label="Crop Offset X"
            valueLabel={`${Math.round(adj.cropX * 100)}%`}
            value={adj.cropX}
            min={-0.5}
            max={0.5}
            step={0.02}
            onChange={(cropX) => onUpdate({ ...clip, adjustments: { ...adj, cropX } })}
          />
          <LabeledSlider
            label="Crop Offset Y"
            valueLabel={`${Math.round(adj.cropY * 100)}%`}
            value={adj.cropY}
            min={-0.5}
            max={0.5}
            step={0.02}
            onChange={(cropY) => onUpdate({ ...clip, adjustments: { ...adj, cropY } })}
          />
          <LabeledSlider
            label="Opacity"
            valueLabel={`${Math.round(adj.opacity * 100)}%`}
            value={adj.opacity}
            min={0}
            max={1}
            step={0.02}
            onChange={(opacity) => onUpdate({ ...clip, adjustments: { ...adj, opacity } })}
          />
          <LabeledSlider
            label="Brightness"
            valueLabel={`${Math.round(adj.brightness)}%`}
            value={adj.brightness}
            min={50}
            max={150}
            step={1}
            onChange={(brightness) => onUpdate({ ...clip, adjustments: { ...adj, brightness } })}
          />
          <LabeledSlider
            label="Contrast"
            valueLabel={`${Math.round(adj.contrast)}%`}
            value={adj.contrast}
            min={50}
            max={150}
            step={1}
            onChange={(contrast) => onUpdate({ ...clip, adjustments: { ...adj, contrast } })}
          />
          <LabeledSlider
            label="Saturation"
            valueLabel={`${Math.round(adj.saturation)}%`}
            value={adj.saturation}
            min={0}
            max={200}
            step={2}
            onChange={(saturation) => onUpdate({ ...clip, adjustments: { ...adj, saturation } })}
          />
          <LabeledSlider
            label="Vignette"
            valueLabel={`${Math.round(adj.vignette)}%`}
            value={adj.vignette}
            min={0}
            max={100}
            step={1}
            onChange={(vignette) => onUpdate({ ...clip, adjustments: { ...adj, vignette } })}
          />
        </div>
      )}
    </div>
  );
};
