'use client';

import React, { useEffect } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
} from 'lucide-react';
import type { ManorThemePreset } from '@/lib/themes';
import {
  TOUCH_DIRECTION_MOVEMENTS,
  type NavigationVisibilityOverride,
  type TouchNavigationDirection,
} from '@/lib/application/touch-navigation';

interface TouchNavigationPadProps {
  visible: boolean;
  autoDetected: boolean;
  override: NavigationVisibilityOverride;
  theme: ManorThemePreset;
  onDirectionChange: (direction: TouchNavigationDirection, pressed: boolean) => void;
  onToggleVisibility: () => void;
}

interface DirectionDefinition {
  id: TouchNavigationDirection;
  label: string;
  axisLabel: string;
  icon: typeof ChevronUp;
  className: string;
}

const DIRECTIONS: DirectionDefinition[] = [
  { id: 'forward', label: 'Move forward', axisLabel: 'Z−', icon: ChevronUp, className: 'touch-navigation-forward' },
  { id: 'left', label: 'Move left', axisLabel: 'X−', icon: ChevronLeft, className: 'touch-navigation-left' },
  { id: 'right', label: 'Move right', axisLabel: 'X+', icon: ChevronRight, className: 'touch-navigation-right' },
  { id: 'backward', label: 'Move backward', axisLabel: 'Z+', icon: ChevronDown, className: 'touch-navigation-backward' },
];

const VERTICAL_DIRECTIONS: DirectionDefinition[] = [
  { id: 'up', label: 'Move up', axisLabel: 'Y+', icon: ArrowUp, className: 'touch-navigation-up' },
  { id: 'down', label: 'Move down', axisLabel: 'Y−', icon: ArrowDown, className: 'touch-navigation-down' },
];

function DirectionButton({
  direction,
  onDirectionChange,
  theme,
}: {
  direction: DirectionDefinition;
  onDirectionChange: TouchNavigationPadProps['onDirectionChange'];
  theme: ManorThemePreset;
}) {
  const { id, label, axisLabel, icon: Icon, className } = direction;
  const ui = theme.ui;
  return (
    <button
      type="button"
      data-direction={id}
      data-axis={axisLabel}
      aria-label={label}
      title={`${label} (${axisLabel})`}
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
      <Icon aria-hidden="true" size={22} strokeWidth={2.5} />
      <span aria-hidden="true" className="touch-navigation-axis">{axisLabel}</span>
    </button>
  );
}

export function TouchNavigationPad({
  visible,
  autoDetected,
  override,
  theme,
  onDirectionChange,
  onToggleVisibility,
}: TouchNavigationPadProps) {
  const ui = theme.ui;

  // If the pad disappears while a finger is down, do not leave any axis
  // moving forever. Releasing every direction is safe when none is pressed.
  useEffect(() => {
    if (visible) return;
    TOUCH_DIRECTION_MOVEMENTS.forEach(({ id }) => onDirectionChange(id, false));
  }, [visible, onDirectionChange]);

  useEffect(() => () => {
    TOUCH_DIRECTION_MOVEMENTS.forEach(({ id }) => onDirectionChange(id, false));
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
        <>
          <div
            role="group"
            aria-label="Vertical movement"
            className="touch-navigation-vertical"
          >
            {VERTICAL_DIRECTIONS.map((direction) => (
              <DirectionButton
                key={direction.id}
                direction={direction}
                onDirectionChange={onDirectionChange}
                theme={theme}
              />
            ))}
          </div>
          <div
            data-testid="touch-navigation-pad"
            role="group"
            aria-label="Touch navigation pad"
            className="touch-navigation-pad child-mode-surface"
            style={{ backgroundColor: `${ui.surface}e8`, borderColor: ui.border }}
            onContextMenu={(event) => event.preventDefault()}
          >
            {DIRECTIONS.map((direction) => (
              <DirectionButton
                key={direction.id}
                direction={direction}
                onDirectionChange={onDirectionChange}
                theme={theme}
              />
            ))}
            <span className="touch-navigation-center" aria-hidden="true">✦</span>
          </div>
        </>
      )}
    </div>
  );
}
