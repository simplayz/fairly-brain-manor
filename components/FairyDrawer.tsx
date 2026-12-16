'use client';

import React, { useRef, useState } from 'react';
import { Download, RotateCcw, Upload, X } from 'lucide-react';
import { FAIRY_SWATCHES } from '@/lib/default-data';
import {
  FairyCustomization,
  FairyHairStyle,
  FairyWandStyle,
  FairyWingStyle,
} from '@/lib/types';

interface FairyDrawerProps {
  fairy: FairyCustomization;
  onUpdateFairy: (updater: (prev: FairyCustomization) => FairyCustomization) => void;
  onExportGlb: () => Promise<void>;
  onUploadGlb: (file: File) => Promise<void>;
  onResetGlb: () => void;
  onClose: () => void;
}

export function FairyDrawer({
  fairy,
  onUpdateFairy,
  onExportGlb,
  onUploadGlb,
  onResetGlb,
  onClose,
}: FairyDrawerProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const handleExport = async () => {
    setBusy(true);
    setStatus(null);
    try {
      await onExportGlb();
      setStatus({ kind: 'success', text: 'Exported pixelized fairy as .glb binary.' });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Export failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatus(null);
    try {
      // Upload resolves only after extension/size/magic-byte validation and
      // IndexedDB persistence succeed — never before (F-10).
      await onUploadGlb(file);
      setStatus({
        kind: 'success',
        text: `Loaded ${file.name} as your active fairy avatar.`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not parse .glb file.',
      });
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <aside className="fixed top-4 right-4 bottom-24 w-[min(390px,calc(100vw-2rem))] bg-[var(--m-surface)] border border-[var(--m-border)] rounded-2xl shadow-xl flex flex-col overflow-hidden z-30">
      <div className="px-5 pt-4 pb-3 border-b border-[var(--m-border)] flex items-center justify-between">
        <div>
          <p className="text-xs text-[var(--m-text-muted)]">3D Pixelized Avatar · GLB</p>
          <h2 className="font-display text-xl font-semibold text-[var(--m-text)]">
            {fairy.name}
          </h2>
        </div>
        <button
          onClick={onClose}
          aria-label="Close fairy customizer"
          className="p-2 rounded-lg text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto manor-scroll p-4 space-y-5">
        {/* GLB Export / Upload */}
        <div className="p-3.5 rounded-xl bg-[var(--m-surface-muted)] border border-[var(--m-border)] space-y-2.5">
          <div className="text-xs font-semibold text-[var(--m-text)]">
            GLB Model Format
          </div>
          <p className="text-[11px] text-[var(--m-text-muted)] leading-relaxed">
            {fairy.customGlbName
              ? `Active custom model: ${fairy.customGlbName}`
              : 'Using built-in procedural pixelized voxel fairy. Export it as a real .glb file or import your own custom .glb avatar.'}
          </p>
          <div className="flex gap-2">
            <button
              onClick={handleExport}
              disabled={busy}
              className="flex-1 py-2 px-2.5 text-xs font-medium bg-[var(--m-text)] text-[var(--m-surface)] rounded-lg hover:opacity-85 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export GLB
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="flex-1 py-2 px-2.5 text-xs font-medium bg-[var(--m-surface-muted)] text-[var(--m-text)] rounded-lg hover:bg-[var(--m-surface-muted)] disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              Load GLB
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".glb"
              onChange={handleFile}
              className="hidden"
            />
          </div>
          {fairy.customGlbName && (
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-[11px] text-[var(--m-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={fairy.pixelizeCustomGlb}
                  onChange={(e) =>
                    onUpdateFairy((prev) => ({
                      ...prev,
                      pixelizeCustomGlb: e.target.checked,
                    }))
                  }
                  className="accent-[#6e8a64]"
                />
                Pixelize / nearest-filter custom GLB
              </label>
              <button
                onClick={onResetGlb}
                className="text-[11px] text-[#8a4d4d] hover:underline flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>
          )}
          {status && (
            <p
              className={`text-[11px] font-medium ${
                status.kind === 'error' ? 'text-[#a84646]' : 'text-[#4f6e49]'
              }`}
              role={status.kind === 'error' ? 'alert' : undefined}
            >
              {status.text}
            </p>
          )}
        </div>

        {/* Identity / DeepAgent Persona */}
        <div className="space-y-2.5">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--m-text-muted)]">Avatar Name</span>
            <input
              value={fairy.name}
              onChange={(e) =>
                onUpdateFairy((prev) => ({ ...prev, name: e.target.value }))
              }
              className="w-full px-3 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--m-text-muted)]">
              DeepAgent Persona
            </span>
            <textarea
              rows={2}
              value={fairy.persona}
              onChange={(e) =>
                onUpdateFairy((prev) => ({ ...prev, persona: e.target.value }))
              }
              className="w-full px-3 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
            />
          </label>
        </div>

        {/* Voxel Styles */}
        <div className="space-y-3">
          <div>
            <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
              Hair Style
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {(['buns', 'bob', 'pixie', 'crown'] as FairyHairStyle[]).map((style) => (
                <button
                  key={style}
                  onClick={() =>
                    onUpdateFairy((prev) => ({ ...prev, hairStyle: style }))
                  }
                  className={`py-1.5 text-[11px] font-medium rounded-md capitalize transition-colors ${
                    fairy.hairStyle === style
                      ? 'bg-[#6e8a64] text-[#faf7f2]'
                      : 'bg-[var(--m-surface-muted)] text-[var(--m-text)] hover:bg-[var(--m-surface-muted)]'
                  }`}
                >
                  {style}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
              Wing Style
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {(['butterfly', 'moth', 'leaf', 'starlight'] as FairyWingStyle[]).map(
                (style) => (
                  <button
                    key={style}
                    onClick={() =>
                      onUpdateFairy((prev) => ({ ...prev, wingStyle: style }))
                    }
                    className={`py-1.5 text-[11px] font-medium rounded-md capitalize transition-colors ${
                      fairy.wingStyle === style
                        ? 'bg-[#6e8a64] text-[#faf7f2]'
                        : 'bg-[var(--m-surface-muted)] text-[var(--m-text)] hover:bg-[var(--m-surface-muted)]'
                    }`}
                  >
                    {style}
                  </button>
                ),
              )}
            </div>
          </div>

          <div>
            <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
              Wand Type
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {(['star', 'acorn', 'crystal', 'quill'] as FairyWandStyle[]).map(
                (style) => (
                  <button
                    key={style}
                    onClick={() =>
                      onUpdateFairy((prev) => ({ ...prev, wandStyle: style }))
                    }
                    className={`py-1.5 text-[11px] font-medium rounded-md capitalize transition-colors ${
                      fairy.wandStyle === style
                        ? 'bg-[#6e8a64] text-[#faf7f2]'
                        : 'bg-[var(--m-surface-muted)] text-[var(--m-text)] hover:bg-[var(--m-surface-muted)]'
                    }`}
                  >
                    {style}
                  </button>
                ),
              )}
            </div>
          </div>

          <div>
            <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
              Pixel Resolution
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(['fine', 'chunky'] as const).map((det) => (
                <button
                  key={det}
                  onClick={() =>
                    onUpdateFairy((prev) => ({ ...prev, voxelDetail: det }))
                  }
                  className={`py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                    fairy.voxelDetail === det
                      ? 'bg-[var(--m-text)] text-[var(--m-surface)]'
                      : 'bg-[var(--m-surface-muted)] text-[var(--m-text)] hover:bg-[var(--m-surface-muted)]'
                  }`}
                >
                  {det} voxels
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Color Swatches */}
        <div className="space-y-3">
          {(
            [
              { label: 'Skin Tone', key: 'skinColor', swatches: FAIRY_SWATCHES.skin },
              { label: 'Hair Color', key: 'hairColor', swatches: FAIRY_SWATCHES.hair },
              { label: 'Dress Color', key: 'dressColor', swatches: FAIRY_SWATCHES.dress },
              { label: 'Wing Tint', key: 'wingColor', swatches: FAIRY_SWATCHES.wing },
            ] as const
          ).map(({ label, key, swatches }) => (
            <div key={key}>
              <span className="text-xs font-medium text-[var(--m-text-muted)] block mb-1.5">
                {label}
              </span>
              <div className="flex flex-wrap gap-2">
                {swatches.map((hex) => (
                  <button
                    key={hex}
                    onClick={() =>
                      onUpdateFairy((prev) => ({ ...prev, [key]: hex }))
                    }
                    aria-label={`${label} ${hex}`}
                    className={`w-7 h-7 rounded-full border-2 transition-transform ${
                      fairy[key] === hex
                        ? 'border-[var(--m-text)] scale-110'
                        : 'border-white'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Motion & Sparkles */}
        <div className="space-y-3">
          <label className="block space-y-1">
            <div className="flex justify-between text-xs text-[var(--m-text-muted)] tabular-nums">
              <span>Avatar Scale</span>
              <span>{fairy.scale.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.65}
              max={1.65}
              step={0.05}
              value={fairy.scale}
              onChange={(e) =>
                onUpdateFairy((prev) => ({
                  ...prev,
                  scale: parseFloat(e.target.value),
                }))
              }
              className="w-full accent-[#6e8a64]"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-xs text-[var(--m-text-muted)] tabular-nums">
              <span>Flutter Speed</span>
              <span>{fairy.hoverSpeed.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.2}
              step={0.1}
              value={fairy.hoverSpeed}
              onChange={(e) =>
                onUpdateFairy((prev) => ({
                  ...prev,
                  hoverSpeed: parseFloat(e.target.value),
                }))
              }
              className="w-full accent-[#6e8a64]"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-[var(--m-text)] cursor-pointer">
            <span>Orbiting Pixel Sparkles</span>
            <input
              type="checkbox"
              checked={fairy.sparkleTrail}
              onChange={(e) =>
                onUpdateFairy((prev) => ({
                  ...prev,
                  sparkleTrail: e.target.checked,
                }))
              }
              className="w-4 h-4 accent-[#6e8a64]"
            />
          </label>
        </div>

        <p className="text-[11px] text-[var(--m-text-muted)] leading-relaxed">
          Move your fairy manually using <strong className="text-[var(--m-text)]">WASD / Arrow keys</strong> and <strong className="text-[var(--m-text)]">Space / Shift</strong> for altitude, or click any 3D room to fly there.
        </p>
      </div>
    </aside>
  );
}
