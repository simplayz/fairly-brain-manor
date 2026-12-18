/** Bounded, content-free validation issues suitable for client JSON responses. */
export const MAX_VALIDATION_ISSUES = 20;
export const MAX_VALIDATION_PATH_CHARS = 160;

export interface ValidationIssueLike {
  code: string;
  path: readonly PropertyKey[];
}

const SAFE_MESSAGES: Record<string, string> = {
  invalid_type: 'Invalid field type.',
  too_small: 'Field is below the allowed bound.',
  too_big: 'Field exceeds the allowed bound.',
  unrecognized_keys: 'Unknown field.',
  invalid_value: 'Invalid field value.',
  invalid_format: 'Invalid field format.',
  custom: 'Invalid field value.',
};

function safePath(path: readonly PropertyKey[]): string {
  const formatted = path
    .map((segment) => {
      if (typeof segment === 'number') return String(segment);
      const cleaned = String(segment).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 80);
      return cleaned || '?';
    })
    .join('.')
    .slice(0, MAX_VALIDATION_PATH_CHARS);
  return formatted || 'body';
}

/**
 * Never copy Zod's raw message: custom refinements and library messages can
 * contain identifiers or user-authored values. Paths are bounded as well.
 */
export function boundedValidationIssues(
  issues: readonly ValidationIssueLike[],
): { path: string; message: string }[] {
  return issues.slice(0, MAX_VALIDATION_ISSUES).map((issue) => ({
    path: safePath(issue.path),
    message: SAFE_MESSAGES[issue.code] ?? 'Invalid field value.',
  }));
}
