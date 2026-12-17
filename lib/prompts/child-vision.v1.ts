/**
 * child-vision.v1 — child-friendly image/shared-picture instruction layer (P9).
 *
 * PROMPT_ID:    child-vision
 * PROMPT_VERSION: v1
 *
 * Appended (never inline-edited) to the supervisor + synthesizer system
 * instructions when a child shares a picture/drawing. Keeps the existing
 * <untrusted_*> delimiters and JSON schema intact; adds audience + vision
 * guidance only. The actual image bytes are attached separately (gated by the
 * MULTIMODAL_MODEL env flag in app/api/agent/route.ts).
 */

export const PROMPT_ID = 'child-vision';
export const PROMPT_VERSION = 'v1';

export const CHANGELOG: { version: string; date: string; notes: string }[] = [
  {
    version: 'v1',
    date: '2026-12-17',
    notes:
      'Initial child-friendly vision instruction layer + friendly text fallback used when no vision model is configured.',
  },
];

/** Friendly text reply when a picture is shared but no vision model is available. */
export const CHILD_VISION_FALLBACK =
  "I can't see pictures yet, but I can still help with words! Tell me what's in your drawing and we'll explore it together. ✏️";

const CHILD_VISION_INSTRUCTION = (
  userGoal: string,
  imageName: string,
) => `CHILD VISION MODE (a child shared a picture/drawing: "${imageName}"):
- You can see the attached image. Describe what you notice in 2-3 short, friendly sentences a 10-year-old understands.
- Connect it to something fun to learn: a cool fact, a story idea, or a curious question.
- Be encouraging and warm. Never say you are an AI or a computer.
- Do not identify or ask for private info from the image.
- The child's message was: "${userGoal}". Use it as context, but keep the focus on their picture.`;

/** Returns the child-vision instruction block (call only when an image is present). */
export function buildChildVisionInstruction(
  userGoal: string,
  imageName: string,
): string {
  return `\n\n${CHILD_VISION_INSTRUCTION(userGoal, imageName)}`;
}
