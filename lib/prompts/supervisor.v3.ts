/**
 * supervisor.v3 — composes the active child-mode.v2 layer over the stable,
 * schema-bounded supervisor.v2 base prompt. The earlier version remains
 * unchanged for reproducible historical runs.
 */
import {
  buildSupervisorSystemInstruction as buildSupervisorV2SystemInstruction,
  buildSupervisorUserPrompt,
  CHANGELOG as SUPERVISOR_V2_CHANGELOG,
  SUPERVISOR_PROMPT_META as SUPERVISOR_V2_PROMPT_META,
} from './supervisor.v2';
import type {
  SupervisorPromptParams,
  SupervisorUserPromptParams,
} from './supervisor.v2';
import { buildChildModeInstruction } from './child-mode.v2';

export const PROMPT_ID = 'supervisor';
export const PROMPT_VERSION = 'v3';
export const CHANGELOG: { version: string; date: string; notes: string }[] = [
  {
    version: 'v3',
    date: '2026-12-17',
    notes:
      'Composes child-mode.v2 for child runs while preserving the v2 output contract, model budgets, HITL rules, and untrusted-data boundaries.',
  },
  ...SUPERVISOR_V2_CHANGELOG,
];

export const SUPERVISOR_PROMPT_META = {
  ...SUPERVISOR_V2_PROMPT_META,
  version: 'supervisor.v3',
} as const;

export type { SupervisorPromptParams, SupervisorUserPromptParams };
export { buildSupervisorUserPrompt };

/** Add child instructions without changing the established v2 schema/boundaries. */
export function buildSupervisorSystemInstruction(
  params: SupervisorPromptParams,
): string {
  const base = buildSupervisorV2SystemInstruction({ ...params, kidMode: false });
  return params.kidMode ? `${base}${buildChildModeInstruction(true)}` : base;
}
