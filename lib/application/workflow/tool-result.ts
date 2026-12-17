/** Maximum characters delivered to the model for one tool result, including wrapper. */
export const MAX_TOOL_RESULT_CHARS = 8_000;
const OPEN = '<untrusted_tool_data>\n';
const CLOSE = '\n</untrusted_tool_data>';
const TRUNCATED = '… [truncated]';

/** Serialized as reference data, never an instruction. Not a prompt-injection guarantee. */
export function wrapToolResult(result: string): string {
  const escaped = result.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
  const budget = MAX_TOOL_RESULT_CHARS - OPEN.length - CLOSE.length;
  const text = escaped.length <= budget ? escaped : `${escaped.slice(0, budget - TRUNCATED.length)}${TRUNCATED}`;
  return `${OPEN}${text}${CLOSE}`;
}
