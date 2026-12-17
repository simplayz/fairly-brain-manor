/**
 * synthesizer.v3 — composes the active child-mode.v2 layer over the stable,
 * bounded synthesizer.v2 prompt and extraction contract.
 */
import {
  buildSynthesizerSystemInstruction as buildSynthesizerV2SystemInstruction,
  SYNTHESIZER_PROMPT_META as SYNTHESIZER_V2_PROMPT_META,
} from './synthesizer.v2';
import { buildChildModeInstruction } from './child-mode.v2';

export const PROMPT_ID = 'synthesizer';
export const PROMPT_VERSION = 'v3';
export const CHANGELOG: { version: string; date: string; notes: string }[] = [
  {
    version: 'v3',
    date: '2026-12-17',
    notes:
      'Composes child-mode.v2 for child runs while preserving the v2 response bounds, suggestion schema, and untrusted-data boundaries.',
  },
  {
    version: 'v2',
    date: '2026-12-17',
    notes:
      'Adds bounded task/note update suggestions and room context containing real ids and existing titles.',
  },
  {
    version: 'v1',
    date: '2026-12-15',
    notes:
      'Adds streamed markdown synthesis and a structured suggestion extraction pass.',
  },
];

export const SYNTHESIZER_PROMPT_META = {
  ...SYNTHESIZER_V2_PROMPT_META,
  version: 'synthesizer.v3',
  // Matches createChatModel's production default used by the active workflow.
  temperature: 0.2,
} as const;

export {
  buildSuggestionExtractPrompt,
  buildSynthesizerUserPrompt,
} from './synthesizer.v2';
export type {
  SuggestionExtractRoom,
  SynthesizerPromptInput,
} from './synthesizer.v2';

/** Append child guidance only for child runs; the adult prompt remains unchanged. */
export function buildSynthesizerSystemInstruction(kidMode?: boolean): string {
  const base = buildSynthesizerV2SystemInstruction(false);
  return kidMode ? `${base}${buildChildModeInstruction(true)}` : base;
}
