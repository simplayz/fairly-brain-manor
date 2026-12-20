import { createChatModel } from '@/lib/ai/model';
import {
  buildVideoAiMessages,
  videoAiDecisionSchema,
  type VideoAiInput,
} from '@/lib/application/video/selection';

export function videoAiConfigured(): boolean {
  return Boolean(process.env.OPENCODE_API_KEY?.trim());
}

export async function requestVideoAiDecision(input: VideoAiInput): Promise<unknown> {
  const model = createChatModel({
    temperature: 0,
    maxTokens: 500,
    streaming: false,
  });
  const structured = model.withStructuredOutput(videoAiDecisionSchema, {
    name: 'child_video_curator',
    method: 'functionCalling',
  });
  const raw: unknown = await structured.invoke(buildVideoAiMessages(input), {
    signal: AbortSignal.timeout(30_000),
  });
  // Parse at the adapter boundary as well as at the approved-library check.
  return videoAiDecisionSchema.parse(raw);
}
