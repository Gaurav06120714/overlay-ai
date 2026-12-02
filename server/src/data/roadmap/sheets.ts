// DSA roadmap curricula, modelled on the GeeksforGeeks "Complete Guide to DSA"
// 5-phase path, mapped onto Overlay's beginner/intermediate/pro levels.
// Phase 1 (language prerequisites) and Phase 4 (libraries) adapt to the user's
// chosen language. `key` must be globally unique & stable — progress is keyed on it.

export type SheetDifficulty = 'easy' | 'med' | 'hard';
export type SheetLink = { label: string; url: string };
export type SheetProblem = {
  key: string;
  title: string;
  difficulty?: SheetDifficulty; // omitted for concept/learn items
  tag?: string;                 // shown when there's no difficulty (e.g. "Concept")
  links?: SheetLink[];
};
export type SheetTopic = { title: string; problems: SheetProblem[] };
export type SheetStep = { title: string; topics: SheetTopic[] };
export type Sheet = { level: string; title: string; blurb: string; steps: SheetStep[] };

const lc = (slug: string): SheetLink => ({ label: 'LeetCode', url: `https://leetcode.com/problems/${slug}/` });
// A learn/concept checklist item (no external link — it's a "learn this" checkbox).
const concept = (key: string, title: string, tag = 'Concept'): SheetProblem => ({ key, title, tag });

export const LEVELS = ['beginner', 'intermediate', 'pro'] as const;
export type Level = (typeof LEVELS)[number];
// Only Pro requires clearing a gate test; beginner & intermediate are open.
export const GATED_LEVELS = ['pro'] as const;

// ── Phase 1: language-specific prerequisites (from the GFG guide) ──
const LANG_PREREQS: Record<string, string[]> = {
  c: ['Variables & Data Types', 'Loops', 'Conditional Statements', 'Functions', 'Pointers & Dynamic Memory Allocation', 'Structures & Unions'],
  cpp: ['Variables & Data Types', 'Loops', 'Conditional Statements', 'Functions', 'Pointers & References', 'Classes & Objects (OOP)'],
  java: ['Variables & Data Types', 'Loops', 'Conditional Statements', 'References', 'Methods', 'Classes & Objects (OOP)'],
  python: ['Variables & Data Types', 'Loops', 'Conditional Statements', 'Functions', 'Classes & Objects (OOP)'],
  javascript: ['Variables & Data Types', 'Loops', 'Conditional Statements', 'Functions', 'Classes & Objects (OOP)'],
  typescript: ['Variables & Types', 'Loops', 'Conditional Statements', 'Functions', 'Interfaces', 'Classes & Objects (OOP)'],
  go: ['Variables & Data Types', 'Loops', 'Conditional Statements', 'Functions', 'Structs & Methods'],
  rust: ['Variables & Ownership', 'Loops', 'Conditional Statements', 'Functions', 'Structs & Traits'],
  csharp: ['Variables & Data Types', 'Loops', 'Conditional Statements', 'Methods', 'Classes & Objects (OOP)'],
};

// ── Phase 4: language-specific libraries/packages (from the GFG guide) ──
const LANG_LIBS: Record<string, string[]> = {
  cpp: ['STL containers: vector, stack, queue, deque', 'STL: priority_queue (heap)', 'STL: map, set, unordered_map, unordered_set', 'STL algorithms: sort, lower_bound, next_permutation'],
  java: ['java.util: ArrayList, LinkedList', 'java.util: HashMap, HashSet, TreeMap', 'java.util: PriorityQueue, Stack, ArrayDeque', 'Collections & Arrays utility methods'],
  python: ['collections: deque, Counter, defaultdict', 'heapq (binary heap)', 'bisect (binary search on sorted lists)', 'itertools & functools'],
  javascript: ['Array methods: map, filter, reduce, sort', 'Map & Set', 'Object as a hash map'],
  typescript: ['Array methods: map, filter, reduce, sort', 'Map & Set (typed)', 'Record & Map for hashing'],
  c: ['No standard containers — implement arrays & linked lists yourself', 'stdlib: qsort, bsearch'],
  go: ['slices & maps (built-in)', 'container/list, container/heap', 'sort package'],
  rust: ['Vec, VecDeque, String', 'HashMap, HashSet, BTreeMap', 'BinaryHeap', 'Iterator adapters'],
  csharp: ['List, LinkedList, Stack, Queue', 'Dictionary, HashSet, SortedSet', 'PriorityQueue', 'LINQ'],
};

function prereqStep(lang: string): SheetStep {
  const list = LANG_PREREQS[lang] ?? LANG_PREREQS.python;
  const items = list.map((t, i) => concept(`bg-s1-${lang}-${i}`, t, 'Learn'));
  // Only add a standalone OOP item when the language's list doesn't already cover it.
  if (!list.some((t) => /OOP/.test(t))) items.push(concept(`bg-s1-${lang}-oop`, 'Object-Oriented Programming (OOP)', 'Learn'));
  return { title: 'Step 1 · Language & Core Concepts', topics: [{ title: 'Prerequisites for your language', problems: items }] };
}

function librariesStep(lang: string): SheetStep {
  const items = (LANG_LIBS[lang] ?? ['Explore your language’s standard data-structure library']).map((t, i) => concept(`pr-lib-${lang}-${i}`, t, 'Learn'));
  return { title: 'Step 5 · Libraries & Packages', topics: [{ title: 'Know your standard library', problems: items }] };
}

function beginner(lang: string): Sheet {
  return {
    level: 'beginner',
    title: 'Beginner — Foundations',
    blurb: 'Learn the language, build logic, understand complexity, then start arrays, strings, searching & sorting.',
    steps: [
      prereqStep(lang),
      {
        title: 'Step 2 · Logic Building & Complexity',
        topics: [
          {
            title: 'Complexity (asymptotic notation)',
            problems: [
              concept('bg-cx-1', 'Time & Space Complexity', 'Learn'),
              concept('bg-cx-2', 'Big O — O()', 'Learn'),
              concept('bg-cx-3', 'Omega — Ω()', 'Learn'),
              concept('bg-cx-4', 'Theta — Θ()', 'Learn'),
            ],
          },
          {
            title: 'Logic building',
            problems: [
              { key: 'bg-lg-1', title: 'FizzBuzz', difficulty: 'easy', links: [lc('fizz-buzz')] },
              { key: 'bg-lg-2', title: 'Palindrome Number', difficulty: 'easy', links: [lc('palindrome-number')] },
              { key: 'bg-lg-3', title: 'Power of Two', difficulty: 'easy', links: [lc('power-of-two')] },
              { key: 'bg-lg-4', title: 'Count digits / Reverse a number', difficulty: 'easy' },
              { key: 'bg-lg-5', title: 'Star & number patterns', difficulty: 'easy' },
            ],
          },
        ],
      },
      {
        title: 'Step 3 · Arrays & Strings',
        topics: [
          {
            title: 'Arrays (easy)',
            problems: [
              { key: 'bg-a-1', title: 'Largest / Second largest element', difficulty: 'easy' },
              { key: 'bg-a-2', title: 'Check if array is sorted', difficulty: 'easy' },
              { key: 'bg-a-3', title: 'Remove Duplicates from Sorted Array', difficulty: 'easy', links: [lc('remove-duplicates-from-sorted-array')] },
              { key: 'bg-a-4', title: 'Move Zeroes', difficulty: 'easy', links: [lc('move-zeroes')] },
            ],
          },
          {
            title: 'Strings (easy)',
            problems: [
              { key: 'bg-str-1', title: 'Reverse String', difficulty: 'easy', links: [lc('reverse-string')] },
              { key: 'bg-str-2', title: 'Valid Palindrome', difficulty: 'easy', links: [lc('valid-palindrome')] },
            ],
          },
        ],
      },
      {
        title: 'Step 4 · Searching & Sorting',
        topics: [
          {
            title: 'Core',
            problems: [
              { key: 'bg-s-1', title: 'Binary Search', difficulty: 'easy', links: [lc('binary-search')] },
              { key: 'bg-s-2', title: 'Bubble / Selection / Insertion sort', difficulty: 'easy' },
            ],
          },
        ],
      },
    ],
  };
}

function intermediate(): Sheet {
  return {
    level: 'intermediate',
    title: 'Intermediate — Core Data Structures',
    blurb: 'Recursion, hashing, stacks & queues, linked lists, and the two-pointer / sliding-window patterns.',
    steps: [
      {
        title: 'Step 1 · Recursion',
        topics: [{ title: 'Core', problems: [
          { key: 'im-r-1', title: 'Subsets', difficulty: 'med', links: [lc('subsets')] },
          { key: 'im-r-2', title: 'Permutations', difficulty: 'med', links: [lc('permutations')] },
          { key: 'im-r-3', title: 'Combination Sum', difficulty: 'med', links: [lc('combination-sum')] },
        ] }],
      },
      {
        title: 'Step 2 · Hashing',
        topics: [{ title: 'Core', problems: [
          { key: 'im-h-1', title: 'Two Sum', difficulty: 'easy', links: [lc('two-sum')] },
          { key: 'im-h-2', title: 'Group Anagrams', difficulty: 'med', links: [lc('group-anagrams')] },
          { key: 'im-h-3', title: 'Top K Frequent Elements', difficulty: 'med', links: [lc('top-k-frequent-elements')] },
        ] }],
      },
      {
        title: 'Step 3 · Stack & Queue',
        topics: [{ title: 'Core', problems: [
          { key: 'im-sq-1', title: 'Valid Parentheses', difficulty: 'easy', links: [lc('valid-parentheses')] },
          { key: 'im-sq-2', title: 'Min Stack', difficulty: 'med', links: [lc('min-stack')] },
          { key: 'im-sq-3', title: 'Next Greater Element I', difficulty: 'easy', links: [lc('next-greater-element-i')] },
          { key: 'im-sq-4', title: 'Implement Queue using Stacks', difficulty: 'easy', links: [lc('implement-queue-using-stacks')] },
        ] }],
      },
      {
        title: 'Step 4 · Linked List',
        topics: [{ title: 'Core', problems: [
          { key: 'im-ll-1', title: 'Reverse Linked List', difficulty: 'easy', links: [lc('reverse-linked-list')] },
          { key: 'im-ll-2', title: 'Linked List Cycle', difficulty: 'easy', links: [lc('linked-list-cycle')] },
          { key: 'im-ll-3', title: 'Middle of the Linked List', difficulty: 'easy', links: [lc('middle-of-the-linked-list')] },
          { key: 'im-ll-4', title: 'Merge Two Sorted Lists', difficulty: 'easy', links: [lc('merge-two-sorted-lists')] },
          { key: 'im-ll-5', title: 'Remove Nth Node From End', difficulty: 'med', links: [lc('remove-nth-node-from-end-of-list')] },
        ] }],
      },
      {
        title: 'Step 5 · Two Pointer & Sliding Window',
        topics: [{ title: 'Patterns', problems: [
          { key: 'im-tp-1', title: '3Sum', difficulty: 'med', links: [lc('3sum')] },
          { key: 'im-tp-2', title: 'Container With Most Water', difficulty: 'med', links: [lc('container-with-most-water')] },
          { key: 'im-tp-3', title: 'Longest Substring Without Repeating Characters', difficulty: 'med', links: [lc('longest-substring-without-repeating-characters')] },
          { key: 'im-tp-4', title: 'Minimum Size Subarray Sum', difficulty: 'med', links: [lc('minimum-size-subarray-sum')] },
        ] }],
      },
    ],
  };
}

function pro(lang: string): Sheet {
  return {
    level: 'pro',
    title: 'Pro — Advanced & Interview',
    blurb: 'Heaps, trees, graphs, DP, greedy and backtracking, your language’s libraries, and an SDE-style problem set.',
    steps: [
      {
        title: 'Step 1 · Heap & Greedy',
        topics: [{ title: 'Core', problems: [
          { key: 'pr-hp-1', title: 'Kth Largest Element in an Array', difficulty: 'med', links: [lc('kth-largest-element-in-an-array')] },
          { key: 'pr-hp-2', title: 'Merge k Sorted Lists', difficulty: 'hard', links: [lc('merge-k-sorted-lists')] },
          { key: 'pr-hp-3', title: 'Task Scheduler', difficulty: 'med', links: [lc('task-scheduler')] },
          { key: 'pr-hp-4', title: 'Jump Game', difficulty: 'med', links: [lc('jump-game')] },
        ] }],
      },
      {
        title: 'Step 2 · Trees & Graphs',
        topics: [
          { title: 'Trees', problems: [
            { key: 'pr-t-1', title: 'Lowest Common Ancestor of a Binary Tree', difficulty: 'med', links: [lc('lowest-common-ancestor-of-a-binary-tree')] },
            { key: 'pr-t-2', title: 'Binary Tree Maximum Path Sum', difficulty: 'hard', links: [lc('binary-tree-maximum-path-sum')] },
            { key: 'pr-t-3', title: 'Serialize and Deserialize Binary Tree', difficulty: 'hard', links: [lc('serialize-and-deserialize-binary-tree')] },
          ] },
          { title: 'Graphs', problems: [
            { key: 'pr-g-1', title: 'Number of Islands', difficulty: 'med', links: [lc('number-of-islands')] },
            { key: 'pr-g-2', title: 'Course Schedule', difficulty: 'med', links: [lc('course-schedule')] },
            { key: 'pr-g-3', title: 'Word Ladder', difficulty: 'hard', links: [lc('word-ladder')] },
            { key: 'pr-g-4', title: 'Network Delay Time (Dijkstra)', difficulty: 'med', links: [lc('network-delay-time')] },
          ] },
        ],
      },
      {
        title: 'Step 3 · Dynamic Programming',
        topics: [{ title: '1D / 2D DP', problems: [
          { key: 'pr-dp-1', title: 'Climbing Stairs', difficulty: 'easy', links: [lc('climbing-stairs')] },
          { key: 'pr-dp-2', title: 'House Robber', difficulty: 'med', links: [lc('house-robber')] },
          { key: 'pr-dp-3', title: 'Coin Change', difficulty: 'med', links: [lc('coin-change')] },
          { key: 'pr-dp-4', title: 'Longest Increasing Subsequence', difficulty: 'med', links: [lc('longest-increasing-subsequence')] },
          { key: 'pr-dp-5', title: 'Longest Common Subsequence', difficulty: 'med', links: [lc('longest-common-subsequence')] },
          { key: 'pr-dp-6', title: 'Edit Distance', difficulty: 'hard', links: [lc('edit-distance')] },
        ] }],
      },
      {
        title: 'Step 4 · Backtracking',
        topics: [{ title: 'Core', problems: [
          { key: 'pr-bt-1', title: 'N-Queens', difficulty: 'hard', links: [lc('n-queens')] },
          { key: 'pr-bt-2', title: 'Word Search', difficulty: 'med', links: [lc('word-search')] },
          { key: 'pr-bt-3', title: 'Sudoku Solver', difficulty: 'hard', links: [lc('sudoku-solver')] },
        ] }],
      },
      librariesStep(lang),
      {
        title: 'Step 6 · SDE Sheet (Challenging)',
        topics: [{ title: 'Must-solve for interviews', problems: [
          { key: 'pr-sde-1', title: 'Trapping Rain Water', difficulty: 'hard', links: [lc('trapping-rain-water')] },
          { key: 'pr-sde-2', title: 'Median of Two Sorted Arrays', difficulty: 'hard', links: [lc('median-of-two-sorted-arrays')] },
          { key: 'pr-sde-3', title: 'Largest Rectangle in Histogram', difficulty: 'hard', links: [lc('largest-rectangle-in-histogram')] },
          { key: 'pr-sde-4', title: 'Sliding Window Maximum', difficulty: 'hard', links: [lc('sliding-window-maximum')] },
          { key: 'pr-sde-5', title: 'LRU Cache', difficulty: 'med', links: [lc('lru-cache')] },
        ] }],
      },
    ],
  };
}

/** Build a level's sheet for a given language (Phase 1 & 4 adapt to the language). */
export function buildSheet(level: string, prefLang = 'python'): Sheet | null {
  if (level === 'beginner') return beginner(prefLang);
  if (level === 'intermediate') return intermediate();
  if (level === 'pro') return pro(prefLang);
  return null;
}

export function countProblems(level: string, prefLang = 'python'): number {
  const s = buildSheet(level, prefLang);
  if (!s) return 0;
  return s.steps.reduce((n, st) => n + st.topics.reduce((m, t) => m + t.problems.length, 0), 0);
}
