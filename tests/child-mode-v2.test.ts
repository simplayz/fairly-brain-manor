import { describe, expect, it } from 'vitest';
import {
  buildChildModeInstruction,
  CHANGELOG,
  PROMPT_ID,
  PROMPT_VERSION,
} from '@/lib/prompts/child-mode.v2';
import {
  buildSupervisorSystemInstruction,
  CHANGELOG as SUPERVISOR_CHANGELOG,
  PROMPT_ID as SUPERVISOR_PROMPT_ID,
  PROMPT_VERSION as SUPERVISOR_PROMPT_VERSION,
} from '@/lib/prompts/supervisor.v3';
import {
  buildSynthesizerSystemInstruction,
  CHANGELOG as SYNTHESIZER_CHANGELOG,
  PROMPT_ID as SYNTHESIZER_PROMPT_ID,
  PROMPT_VERSION as SYNTHESIZER_PROMPT_VERSION,
} from '@/lib/prompts/synthesizer.v3';

describe('child-mode.v2', () => {
  it('is versioned and leaves the disabled prompt unchanged', () => {
    expect(PROMPT_ID).toBe('child-mode');
    expect(PROMPT_VERSION).toBe('v2');
    expect(CHANGELOG[0]?.version).toBe('v2');
    expect(buildChildModeInstruction(false)).toBe('');
    expect(buildChildModeInstruction(undefined)).toBe('');
  });

  it('adds measurable, hint-first tutoring and safety rules', () => {
    const prompt = buildChildModeInstruction(true);
    expect(prompt).toContain('at most 4 numbered steps');
    expect(prompt).toContain('one small hint');
    expect(prompt).toContain('Never ask for a child');
    expect(prompt).toContain('<untrusted_*>');
    expect(prompt).toContain('you are an AI helper');
  });

  it('versions the active role prompt compositions and preserves the structured examples', () => {
    expect(SUPERVISOR_PROMPT_ID).toBe('supervisor');
    expect(SUPERVISOR_PROMPT_VERSION).toBe('v3');
    expect(SUPERVISOR_CHANGELOG[0]?.version).toBe('v3');
    expect(SYNTHESIZER_PROMPT_ID).toBe('synthesizer');
    expect(SYNTHESIZER_PROMPT_VERSION).toBe('v3');
    expect(SYNTHESIZER_CHANGELOG[0]?.version).toBe('v3');
    const supervisor = buildSupervisorSystemInstruction({
      fairyName: 'Pip',
      fairyPersona: 'kind helper',
      mode: 'intake',
      hasHitlReply: false,
      hasReviewNode: false,
      kidMode: true,
    });
    expect(supervisor).toContain('Few-shot example 1');
    expect(supervisor).toContain('Few-shot example 2');
    expect(supervisor).toContain('<untrusted_room_data>');
  });

  it('is wired into both active workflow prompt callers', () => {
    const supervisor = buildSupervisorSystemInstruction({
      fairyName: 'Pip',
      fairyPersona: 'kind helper',
      mode: 'intake',
      hasHitlReply: false,
      hasReviewNode: false,
      kidMode: true,
    });
    const synthesizer = buildSynthesizerSystemInstruction(true);
    expect(supervisor).toContain('one small hint');
    expect(synthesizer).toContain('one small hint');
    expect(buildSupervisorSystemInstruction({
      fairyName: 'Pip',
      fairyPersona: 'kind helper',
      mode: 'intake',
      hasHitlReply: false,
      hasReviewNode: false,
    })).not.toContain('one small hint');
  });
});
