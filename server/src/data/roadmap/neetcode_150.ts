// NeetCode 150 — a curated list of 150 LeetCode problems grouped by pattern.
// Based on the popular neetcode.io roadmap. `key` prefix: `nc-`.

import type { Sheet, SheetStep } from './sheets';

const lc = (slug: string) => ({ label: 'LeetCode', url: `https://leetcode.com/problems/${slug}/` });

export function neetcode150(): Sheet {
  const steps: SheetStep[] = [
    {
      title: 'Arrays & Hashing',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-ah-1', title: 'Contains Duplicate', difficulty: 'easy', links: [lc('contains-duplicate')] },
        { key: 'nc-ah-2', title: 'Valid Anagram', difficulty: 'easy', links: [lc('valid-anagram')] },
        { key: 'nc-ah-3', title: 'Two Sum', difficulty: 'easy', links: [lc('two-sum')] },
        { key: 'nc-ah-4', title: 'Group Anagrams', difficulty: 'med', links: [lc('group-anagrams')] },
        { key: 'nc-ah-5', title: 'Top K Frequent Elements', difficulty: 'med', links: [lc('top-k-frequent-elements')] },
        { key: 'nc-ah-6', title: 'Encode and Decode Strings', difficulty: 'med' },
        { key: 'nc-ah-7', title: 'Product of Array Except Self', difficulty: 'med', links: [lc('product-of-array-except-self')] },
        { key: 'nc-ah-8', title: 'Valid Sudoku', difficulty: 'med', links: [lc('valid-sudoku')] },
        { key: 'nc-ah-9', title: 'Longest Consecutive Sequence', difficulty: 'med', links: [lc('longest-consecutive-sequence')] },
      ] }],
    },
    {
      title: 'Two Pointers',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-tp-1', title: 'Valid Palindrome', difficulty: 'easy', links: [lc('valid-palindrome')] },
        { key: 'nc-tp-2', title: 'Two Sum II', difficulty: 'med', links: [lc('two-sum-ii-input-array-is-sorted')] },
        { key: 'nc-tp-3', title: '3Sum', difficulty: 'med', links: [lc('3sum')] },
        { key: 'nc-tp-4', title: 'Container With Most Water', difficulty: 'med', links: [lc('container-with-most-water')] },
        { key: 'nc-tp-5', title: 'Trapping Rain Water', difficulty: 'hard', links: [lc('trapping-rain-water')] },
      ] }],
    },
    {
      title: 'Sliding Window',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-sw-1', title: 'Best Time to Buy and Sell Stock', difficulty: 'easy', links: [lc('best-time-to-buy-and-sell-stock')] },
        { key: 'nc-sw-2', title: 'Longest Substring Without Repeating Characters', difficulty: 'med', links: [lc('longest-substring-without-repeating-characters')] },
        { key: 'nc-sw-3', title: 'Longest Repeating Character Replacement', difficulty: 'med', links: [lc('longest-repeating-character-replacement')] },
        { key: 'nc-sw-4', title: 'Permutation in String', difficulty: 'med', links: [lc('permutation-in-string')] },
        { key: 'nc-sw-5', title: 'Minimum Window Substring', difficulty: 'hard', links: [lc('minimum-window-substring')] },
        { key: 'nc-sw-6', title: 'Sliding Window Maximum', difficulty: 'hard', links: [lc('sliding-window-maximum')] },
      ] }],
    },
    {
      title: 'Stack',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-st-1', title: 'Valid Parentheses', difficulty: 'easy', links: [lc('valid-parentheses')] },
        { key: 'nc-st-2', title: 'Min Stack', difficulty: 'med', links: [lc('min-stack')] },
        { key: 'nc-st-3', title: 'Evaluate Reverse Polish Notation', difficulty: 'med', links: [lc('evaluate-reverse-polish-notation')] },
        { key: 'nc-st-4', title: 'Generate Parentheses', difficulty: 'med', links: [lc('generate-parentheses')] },
        { key: 'nc-st-5', title: 'Daily Temperatures', difficulty: 'med', links: [lc('daily-temperatures')] },
        { key: 'nc-st-6', title: 'Car Fleet', difficulty: 'med', links: [lc('car-fleet')] },
        { key: 'nc-st-7', title: 'Largest Rectangle in Histogram', difficulty: 'hard', links: [lc('largest-rectangle-in-histogram')] },
      ] }],
    },
    {
      title: 'Binary Search',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-bs-1', title: 'Binary Search', difficulty: 'easy', links: [lc('binary-search')] },
        { key: 'nc-bs-2', title: 'Search a 2D Matrix', difficulty: 'med', links: [lc('search-a-2d-matrix')] },
        { key: 'nc-bs-3', title: 'Koko Eating Bananas', difficulty: 'med', links: [lc('koko-eating-bananas')] },
        { key: 'nc-bs-4', title: 'Find Minimum in Rotated Sorted Array', difficulty: 'med', links: [lc('find-minimum-in-rotated-sorted-array')] },
        { key: 'nc-bs-5', title: 'Search in Rotated Sorted Array', difficulty: 'med', links: [lc('search-in-rotated-sorted-array')] },
        { key: 'nc-bs-6', title: 'Time Based Key-Value Store', difficulty: 'med', links: [lc('time-based-key-value-store')] },
        { key: 'nc-bs-7', title: 'Median of Two Sorted Arrays', difficulty: 'hard', links: [lc('median-of-two-sorted-arrays')] },
      ] }],
    },
    {
      title: 'Linked List',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-ll-1', title: 'Reverse Linked List', difficulty: 'easy', links: [lc('reverse-linked-list')] },
        { key: 'nc-ll-2', title: 'Merge Two Sorted Lists', difficulty: 'easy', links: [lc('merge-two-sorted-lists')] },
        { key: 'nc-ll-3', title: 'Linked List Cycle', difficulty: 'easy', links: [lc('linked-list-cycle')] },
        { key: 'nc-ll-4', title: 'Reorder List', difficulty: 'med', links: [lc('reorder-list')] },
        { key: 'nc-ll-5', title: 'Remove Nth Node From End', difficulty: 'med', links: [lc('remove-nth-node-from-end-of-list')] },
        { key: 'nc-ll-6', title: 'Copy List with Random Pointer', difficulty: 'med', links: [lc('copy-list-with-random-pointer')] },
        { key: 'nc-ll-7', title: 'Add Two Numbers', difficulty: 'med', links: [lc('add-two-numbers')] },
        { key: 'nc-ll-8', title: 'Find the Duplicate Number', difficulty: 'med', links: [lc('find-the-duplicate-number')] },
        { key: 'nc-ll-9', title: 'LRU Cache', difficulty: 'med', links: [lc('lru-cache')] },
        { key: 'nc-ll-10', title: 'Merge k Sorted Lists', difficulty: 'hard', links: [lc('merge-k-sorted-lists')] },
        { key: 'nc-ll-11', title: 'Reverse Nodes in k-Group', difficulty: 'hard', links: [lc('reverse-nodes-in-k-group')] },
      ] }],
    },
    {
      title: 'Trees',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-tr-1', title: 'Invert Binary Tree', difficulty: 'easy', links: [lc('invert-binary-tree')] },
        { key: 'nc-tr-2', title: 'Maximum Depth of Binary Tree', difficulty: 'easy', links: [lc('maximum-depth-of-binary-tree')] },
        { key: 'nc-tr-3', title: 'Diameter of Binary Tree', difficulty: 'easy', links: [lc('diameter-of-binary-tree')] },
        { key: 'nc-tr-4', title: 'Balanced Binary Tree', difficulty: 'easy', links: [lc('balanced-binary-tree')] },
        { key: 'nc-tr-5', title: 'Same Tree', difficulty: 'easy', links: [lc('same-tree')] },
        { key: 'nc-tr-6', title: 'Subtree of Another Tree', difficulty: 'easy', links: [lc('subtree-of-another-tree')] },
        { key: 'nc-tr-7', title: 'Lowest Common Ancestor of a BST', difficulty: 'med', links: [lc('lowest-common-ancestor-of-a-binary-search-tree')] },
        { key: 'nc-tr-8', title: 'Binary Tree Level Order Traversal', difficulty: 'med', links: [lc('binary-tree-level-order-traversal')] },
        { key: 'nc-tr-9', title: 'Binary Tree Right Side View', difficulty: 'med', links: [lc('binary-tree-right-side-view')] },
        { key: 'nc-tr-10', title: 'Count Good Nodes in Binary Tree', difficulty: 'med', links: [lc('count-good-nodes-in-binary-tree')] },
        { key: 'nc-tr-11', title: 'Validate Binary Search Tree', difficulty: 'med', links: [lc('validate-binary-search-tree')] },
        { key: 'nc-tr-12', title: 'Kth Smallest Element in a BST', difficulty: 'med', links: [lc('kth-smallest-element-in-a-bst')] },
        { key: 'nc-tr-13', title: 'Construct Binary Tree from Preorder and Inorder', difficulty: 'med', links: [lc('construct-binary-tree-from-preorder-and-inorder-traversal')] },
        { key: 'nc-tr-14', title: 'Binary Tree Maximum Path Sum', difficulty: 'hard', links: [lc('binary-tree-maximum-path-sum')] },
        { key: 'nc-tr-15', title: 'Serialize and Deserialize Binary Tree', difficulty: 'hard', links: [lc('serialize-and-deserialize-binary-tree')] },
      ] }],
    },
    {
      title: 'Heap / Priority Queue',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-hp-1', title: 'Kth Largest Element in a Stream', difficulty: 'easy', links: [lc('kth-largest-element-in-a-stream')] },
        { key: 'nc-hp-2', title: 'Last Stone Weight', difficulty: 'easy', links: [lc('last-stone-weight')] },
        { key: 'nc-hp-3', title: 'K Closest Points to Origin', difficulty: 'med', links: [lc('k-closest-points-to-origin')] },
        { key: 'nc-hp-4', title: 'Kth Largest Element in an Array', difficulty: 'med', links: [lc('kth-largest-element-in-an-array')] },
        { key: 'nc-hp-5', title: 'Task Scheduler', difficulty: 'med', links: [lc('task-scheduler')] },
        { key: 'nc-hp-6', title: 'Design Twitter', difficulty: 'med', links: [lc('design-twitter')] },
        { key: 'nc-hp-7', title: 'Find Median from Data Stream', difficulty: 'hard', links: [lc('find-median-from-data-stream')] },
      ] }],
    },
    {
      title: 'Backtracking',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-bt-1', title: 'Subsets', difficulty: 'med', links: [lc('subsets')] },
        { key: 'nc-bt-2', title: 'Combination Sum', difficulty: 'med', links: [lc('combination-sum')] },
        { key: 'nc-bt-3', title: 'Permutations', difficulty: 'med', links: [lc('permutations')] },
        { key: 'nc-bt-4', title: 'Subsets II', difficulty: 'med', links: [lc('subsets-ii')] },
        { key: 'nc-bt-5', title: 'Combination Sum II', difficulty: 'med', links: [lc('combination-sum-ii')] },
        { key: 'nc-bt-6', title: 'Word Search', difficulty: 'med', links: [lc('word-search')] },
        { key: 'nc-bt-7', title: 'Palindrome Partitioning', difficulty: 'med', links: [lc('palindrome-partitioning')] },
        { key: 'nc-bt-8', title: 'Letter Combinations of a Phone Number', difficulty: 'med', links: [lc('letter-combinations-of-a-phone-number')] },
        { key: 'nc-bt-9', title: 'N-Queens', difficulty: 'hard', links: [lc('n-queens')] },
      ] }],
    },
    {
      title: 'Graphs',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-gr-1', title: 'Number of Islands', difficulty: 'med', links: [lc('number-of-islands')] },
        { key: 'nc-gr-2', title: 'Clone Graph', difficulty: 'med', links: [lc('clone-graph')] },
        { key: 'nc-gr-3', title: 'Max Area of Island', difficulty: 'med', links: [lc('max-area-of-island')] },
        { key: 'nc-gr-4', title: 'Pacific Atlantic Water Flow', difficulty: 'med', links: [lc('pacific-atlantic-water-flow')] },
        { key: 'nc-gr-5', title: 'Surrounded Regions', difficulty: 'med', links: [lc('surrounded-regions')] },
        { key: 'nc-gr-6', title: 'Rotting Oranges', difficulty: 'med', links: [lc('rotting-oranges')] },
        { key: 'nc-gr-7', title: 'Course Schedule', difficulty: 'med', links: [lc('course-schedule')] },
        { key: 'nc-gr-8', title: 'Course Schedule II', difficulty: 'med', links: [lc('course-schedule-ii')] },
        { key: 'nc-gr-9', title: 'Redundant Connection', difficulty: 'med', links: [lc('redundant-connection')] },
        { key: 'nc-gr-10', title: 'Word Ladder', difficulty: 'hard', links: [lc('word-ladder')] },
      ] }],
    },
    {
      title: '1-D Dynamic Programming',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-dp1-1', title: 'Climbing Stairs', difficulty: 'easy', links: [lc('climbing-stairs')] },
        { key: 'nc-dp1-2', title: 'Min Cost Climbing Stairs', difficulty: 'easy', links: [lc('min-cost-climbing-stairs')] },
        { key: 'nc-dp1-3', title: 'House Robber', difficulty: 'med', links: [lc('house-robber')] },
        { key: 'nc-dp1-4', title: 'House Robber II', difficulty: 'med', links: [lc('house-robber-ii')] },
        { key: 'nc-dp1-5', title: 'Longest Palindromic Substring', difficulty: 'med', links: [lc('longest-palindromic-substring')] },
        { key: 'nc-dp1-6', title: 'Palindromic Substrings', difficulty: 'med', links: [lc('palindromic-substrings')] },
        { key: 'nc-dp1-7', title: 'Decode Ways', difficulty: 'med', links: [lc('decode-ways')] },
        { key: 'nc-dp1-8', title: 'Coin Change', difficulty: 'med', links: [lc('coin-change')] },
        { key: 'nc-dp1-9', title: 'Maximum Product Subarray', difficulty: 'med', links: [lc('maximum-product-subarray')] },
        { key: 'nc-dp1-10', title: 'Word Break', difficulty: 'med', links: [lc('word-break')] },
        { key: 'nc-dp1-11', title: 'Longest Increasing Subsequence', difficulty: 'med', links: [lc('longest-increasing-subsequence')] },
        { key: 'nc-dp1-12', title: 'Partition Equal Subset Sum', difficulty: 'med', links: [lc('partition-equal-subset-sum')] },
      ] }],
    },
    {
      title: '2-D Dynamic Programming',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-dp2-1', title: 'Unique Paths', difficulty: 'med', links: [lc('unique-paths')] },
        { key: 'nc-dp2-2', title: 'Longest Common Subsequence', difficulty: 'med', links: [lc('longest-common-subsequence')] },
        { key: 'nc-dp2-3', title: 'Best Time to Buy and Sell Stock with Cooldown', difficulty: 'med', links: [lc('best-time-to-buy-and-sell-stock-with-cooldown')] },
        { key: 'nc-dp2-4', title: 'Coin Change II', difficulty: 'med', links: [lc('coin-change-ii')] },
        { key: 'nc-dp2-5', title: 'Target Sum', difficulty: 'med', links: [lc('target-sum')] },
        { key: 'nc-dp2-6', title: 'Interleaving String', difficulty: 'med', links: [lc('interleaving-string')] },
        { key: 'nc-dp2-7', title: 'Longest Increasing Path in a Matrix', difficulty: 'hard', links: [lc('longest-increasing-path-in-a-matrix')] },
        { key: 'nc-dp2-8', title: 'Distinct Subsequences', difficulty: 'hard', links: [lc('distinct-subsequences')] },
        { key: 'nc-dp2-9', title: 'Edit Distance', difficulty: 'hard', links: [lc('edit-distance')] },
        { key: 'nc-dp2-10', title: 'Burst Balloons', difficulty: 'hard', links: [lc('burst-balloons')] },
        { key: 'nc-dp2-11', title: 'Regular Expression Matching', difficulty: 'hard', links: [lc('regular-expression-matching')] },
      ] }],
    },
    {
      title: 'Greedy',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-gd-1', title: 'Maximum Subarray', difficulty: 'med', links: [lc('maximum-subarray')] },
        { key: 'nc-gd-2', title: 'Jump Game', difficulty: 'med', links: [lc('jump-game')] },
        { key: 'nc-gd-3', title: 'Jump Game II', difficulty: 'med', links: [lc('jump-game-ii')] },
        { key: 'nc-gd-4', title: 'Gas Station', difficulty: 'med', links: [lc('gas-station')] },
        { key: 'nc-gd-5', title: 'Hand of Straights', difficulty: 'med', links: [lc('hand-of-straights')] },
        { key: 'nc-gd-6', title: 'Merge Triplets to Form Target Triplet', difficulty: 'med', links: [lc('merge-triplets-to-form-target-triplet')] },
        { key: 'nc-gd-7', title: 'Partition Labels', difficulty: 'med', links: [lc('partition-labels')] },
        { key: 'nc-gd-8', title: 'Valid Parenthesis String', difficulty: 'med', links: [lc('valid-parenthesis-string')] },
      ] }],
    },
    {
      title: 'Intervals',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-iv-1', title: 'Insert Interval', difficulty: 'med', links: [lc('insert-interval')] },
        { key: 'nc-iv-2', title: 'Merge Intervals', difficulty: 'med', links: [lc('merge-intervals')] },
        { key: 'nc-iv-3', title: 'Non-overlapping Intervals', difficulty: 'med', links: [lc('non-overlapping-intervals')] },
        { key: 'nc-iv-4', title: 'Meeting Rooms', difficulty: 'easy' },
        { key: 'nc-iv-5', title: 'Meeting Rooms II', difficulty: 'med' },
        { key: 'nc-iv-6', title: 'Minimum Interval to Include Each Query', difficulty: 'hard', links: [lc('minimum-interval-to-include-each-query')] },
      ] }],
    },
    {
      title: 'Bit Manipulation',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-bm-1', title: 'Single Number', difficulty: 'easy', links: [lc('single-number')] },
        { key: 'nc-bm-2', title: 'Number of 1 Bits', difficulty: 'easy', links: [lc('number-of-1-bits')] },
        { key: 'nc-bm-3', title: 'Counting Bits', difficulty: 'easy', links: [lc('counting-bits')] },
        { key: 'nc-bm-4', title: 'Reverse Bits', difficulty: 'easy', links: [lc('reverse-bits')] },
        { key: 'nc-bm-5', title: 'Missing Number', difficulty: 'easy', links: [lc('missing-number')] },
        { key: 'nc-bm-6', title: 'Sum of Two Integers', difficulty: 'med', links: [lc('sum-of-two-integers')] },
        { key: 'nc-bm-7', title: 'Reverse Integer', difficulty: 'med', links: [lc('reverse-integer')] },
      ] }],
    },
    {
      title: 'Tries & Advanced',
      topics: [{ title: 'Core', problems: [
        { key: 'nc-tr2-1', title: 'Implement Trie (Prefix Tree)', difficulty: 'med', links: [lc('implement-trie-prefix-tree')] },
        { key: 'nc-tr2-2', title: 'Design Add and Search Words Data Structure', difficulty: 'med', links: [lc('design-add-and-search-words-data-structure')] },
        { key: 'nc-tr2-3', title: 'Word Search II', difficulty: 'hard', links: [lc('word-search-ii')] },
      ] }],
    },
  ];

  return {
    level: 'neetcode_150',
    title: 'NeetCode 150',
    blurb: '150 problems organised by pattern — the go-to roadmap for cracking FAANG interviews, from neetcode.io.',
    steps,
  };
}

export function countNeetcode150(): number {
  const s = neetcode150();
  return s.steps.reduce((n, st) => n + st.topics.reduce((m, t) => m + t.problems.length, 0), 0);
}
