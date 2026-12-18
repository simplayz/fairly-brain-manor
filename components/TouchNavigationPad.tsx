'use client';

import React, { useEffect } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Eye, EyeOff } from 'lucide-react';
import type { ManorThemePreset } from '@/lib/themes';
import type {
  NavigationVisibilityOverride,
  TouchNavigationDirection,
} from '@/lib/application/touch-navigation';

interface TouchNavigationPadProps {
  visible: boolean;
  autoDetected: boolean;
  override: NavigationVisibilityOverride;
  theme: ManorThemePreset;
  onDirectionChange: (direction: TouchNavigationDirection, pressed: boolean) => void;
  onToggleVisibility: () => void;
}

const DIRECTIONS: Array<{
  id: TouchNavigationDirection;
  label: string;
  icon: typeof ChevronUp;
  className: string;
}> = [
  { id: 'up', label: 'Move forward', icon: ChevronUp, className: 'touch-navigation-up' },
  { id: 'left', label: 'Move left', icon: ChevronLeft, className: 'touch-navigation-left' },
  { id: 'right', label: 'Move right', icon: ChevronRight, className: 'touch-navigation-right' },
  { id: 'down', label: 'Move backward', icon: ChevronDown, className: 'touch-navigation-down' },
];

export function TouchNavigationPad({
  visible,
  autoDetected,
  override,
  theme,
  onDirectionChange,
  onToggleVisibility,
}: TouchNavigationPadProps) {
  const ui = theme.ui;

  // If the pad disappears while a finger is down, do not leave the avatar
  // moving forever. Releasing every direction is safe when none is pressed.
  useEffect(() => {
    if (visible) return;
    DIRECTIONS.forEach(({ id }) => onDirectionChange(id, false));
  }, [visible, onDirectionChange]);

  useEffect(() => () => {
    DIRECTIONS.forEach(({ id }) => onDirectionChange(id, false));
  }, [onDirectionChange]);

  return (
    <div
      className={`touch-navigation ${visible ? 'is-visible' : ''}`}
      data-override={override === null ? 'auto' : override ? 'show' : 'hide'}
      style={{ color: ui.text }}
    >
      <button
        type="button"
        data-testid="touch-navigation-toggle"
        aria-label={visible ? 'Hide navigation pad' : 'Show navigation pad'}
        title={`${visible ? 'Hide' : 'Show'} navigation pad (${autoDetected ? 'touch detected' : 'no touch detected'})`}
        aria-pressed={visible}
        onClick={onToggleVisibility}
        className="touch-navigation-toggle child-secondary"
        style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
      >
        {visible ? <EyeOff aria-hidden="true" size={20} /> : <Eye aria-hidden="true" size={20} />}
      </button>

      {visible && (
        <div
          data-testid="touch-navigation-pad"
          role="group"
          aria-label="Touch navigation pad"
          className="touch-navigation-pad child-mode-surface"
          style={{ backgroundColor: `${ui.surface}e8`, borderColor: ui.border }}
          onContextMenu={(event) => event.preventDefault()}
        >
          {DIRECTIONS.map(({ id, label, icon: Icon, className }) => (
            <button
              key={id}
              type="button"
              data-direction={id}
              aria-label={label}
              className={`touch-navigation-direction ${className} child-secondary`}
              style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
              onPointerDown={(event) => {
                if (event.pointerType === 'mouse' && event.button !== 0) return;
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                onDirectionChange(id, true);
              }}
              onPointerUp={(event) => {
                event.preventDefault();
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }
                onDirectionChange(id, false);
              }}
              onPointerCancel={() => onDirectionChange(id, false)}
              onLostPointerCapture={() => onDirectionChange(id, false)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                if (!event.repeat) onDirectionChange(id, true);
              }}
              onKeyUp={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                onDirectionChange(id, false);
              }}
              onBlur={() => onDirectionChange(id, false)}
            >
              <Icon aria-hidden="true" size={28} strokeWidth={2.5} />
            </button>
          ))}
          <span className="touch-navigation-center" aria-hidden="true">✦</span>
        </div>
      )}
    </div>
  );
}
