/**
 * Turns the raw text of a failed model call into something a person can act on. The raw text
 * stays available behind "Details"; it is never the headline. Classification reads the text only
 * (the server forwards provider messages), so unknown messages fall back to a calm generic line.
 */
export type ErrorKind =
  | 'budget'
  | 'session'
  | 'network'
  | 'timeout'
  | 'interrupted'
  | 'quota'
  | 'rate'
  | 'auth'
  | 'model'
  | 'blocked'
  | 'unknown';

export type FriendlyError = {
  kind: ErrorKind;
  title: string;
  hint: string;
  /** Open the Models panel (a key or model problem), or just retry. */
  action: 'models' | 'retry';
  /** Whether the raw text adds anything (false when the raw text is already the message). */
  details: boolean;
};

const rules: [ErrorKind, RegExp, Omit<FriendlyError, 'kind'>][] = [
  [
    'budget',
    /exceeds the context budget|nothing was sent/i,
    { title: '', hint: '', action: 'retry', details: false },
  ],
  [
    'session',
    /sign in to continue|session expired|sign in again/i,
    {
      title: 'Your session expired',
      hint: 'Sign in again, then retry.',
      action: 'retry',
      details: true,
    },
  ],
  [
    'network',
    /failed to fetch|networkerror|load failed|network error|fetch failed|unable to contact|could not reach|econn|socket hang up|offline/i,
    {
      title: "Can't reach the server",
      hint: 'Check your connection, then retry.',
      action: 'retry',
      details: true,
    },
  ],
  [
    'timeout',
    /timed out|timeout/i,
    {
      title: 'The request took too long',
      hint: 'Retry in a moment.',
      action: 'retry',
      details: true,
    },
  ],
  [
    'interrupted',
    /interrupted|disconnected|no response stream/i,
    {
      title: 'The response was cut off',
      hint: 'Retry to generate it again.',
      action: 'retry',
      details: true,
    },
  ],
  [
    'quota',
    /quota|billing|insufficient|credit|payment required|exceeded your current/i,
    {
      title: 'Your account is out of credit or quota',
      hint: 'Check billing with the provider, or switch models.',
      action: 'models',
      details: true,
    },
  ],
  [
    'rate',
    /rate.?limit|too many requests|\b429\b|overloaded|\b529\b|at capacity|already streaming/i,
    {
      title: 'The provider is busy',
      hint: 'Wait a moment, then retry.',
      action: 'retry',
      details: true,
    },
  ],
  [
    'auth',
    /api.?key|x-api-key|unauthori[sz]ed|authentication|permission denied|forbidden|\b40[13]\b|configure this provider/i,
    {
      title: 'Your API key was rejected',
      hint: 'Check the key in Models.',
      action: 'models',
      details: true,
    },
  ],
  [
    'model',
    /(model).*(not found|does not exist|unavailable|not supported|deprecated|decommissioned|access)|no such model|invalid model|valid model/i,
    {
      title: "This model isn't available to your key",
      hint: 'Pick another model.',
      action: 'models',
      details: true,
    },
  ],
  [
    'blocked',
    /blocked the prompt|safety|content.?policy|stopped the response|refus|moderation/i,
    {
      title: 'The provider declined this prompt',
      hint: 'Rephrase it or try another model.',
      action: 'retry',
      details: true,
    },
  ],
];

export function friendlyError(raw: string): FriendlyError {
  const text = raw.trim();
  for (const [kind, pattern, result] of rules)
    if (pattern.test(text))
      return kind === 'budget' ? { ...result, kind, title: text, hint: '' } : { ...result, kind };
  return {
    kind: 'unknown',
    title: "The model couldn't answer",
    hint: 'Try again, or open Details to see what the provider said.',
    action: 'retry',
    details: true,
  };
}
