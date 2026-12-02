// Gate tests that unlock a level (only Pro is gated). Answers & test cases stay
// server-side; getGatePublic() strips them before sending to the client.

export type GateMcq = { key: string; q: string; options: string[]; answer: number };
export type GateCoding = { key: string; title: string; prompt: string; tests: { input: string; expected: string }[] };
export type Gate = { level: string; passScore: number; mcqs: GateMcq[]; coding: GateCoding };

const proGate: Gate = {
  level: 'pro',
  passScore: 2, // score = (# correct MCQs) + (coding all-pass ? 1 : 0); pass if >= 2 of 3
  mcqs: [
    {
      key: 'pr-mcq-1',
      q: 'What is the time complexity of binary search on a sorted array of n elements?',
      options: ['O(n)', 'O(log n)', 'O(n log n)', 'O(1)'],
      answer: 1,
    },
    {
      key: 'pr-mcq-2',
      q: 'Which technique solves the "Maximum Subarray" problem in O(n)?',
      options: ['Dynamic programming (Kadane’s algorithm)', 'Merge sort', 'Binary search', 'Union-Find'],
      answer: 0,
    },
  ],
  coding: {
    key: 'pr-code-1',
    title: 'Maximum Subarray Sum',
    prompt:
      'Read a single line of space-separated integers from stdin and print the maximum sum of any non-empty contiguous subarray (Kadane’s algorithm).\n\nExample: input "-2 1 -3 4 -1 2 1 -5 4" → output "6".',
    tests: [
      { input: '-2 1 -3 4 -1 2 1 -5 4', expected: '6' },
      { input: '1 2 3 4', expected: '10' },
      { input: '-1 -2 -3', expected: '-1' },
    ],
  },
};

export const GATES: Record<string, Gate> = { pro: proGate };

export function getGatePublic(level: string) {
  const g = GATES[level];
  if (!g) return null;
  return {
    level: g.level,
    mcqs: g.mcqs.map((m) => ({ key: m.key, q: m.q, options: m.options })),
    coding: { key: g.coding.key, title: g.coding.title, prompt: g.coding.prompt },
  };
}
