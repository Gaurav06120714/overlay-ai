// Blind 75 — the original 75 must-do LeetCode problems for interview prep.
// Compiled by a Meta engineer. `key` prefix: `b75-`.

import type { Sheet, SheetStep } from './sheets';

const lc = (slug: string) => ({ label: 'LeetCode', url: `https://leetcode.com/problems/${slug}/` });

export function blind75(): Sheet {
  const steps: SheetStep[] = [
    {
      title: 'Array',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-a-1', title: 'Two Sum', difficulty: 'easy', links: [lc('two-sum')] },
        { key: 'b75-a-2', title: 'Best Time to Buy and Sell Stock', difficulty: 'easy', links: [lc('best-time-to-buy-and-sell-stock')] },
        { key: 'b75-a-3', title: 'Contains Duplicate', difficulty: 'easy', links: [lc('contains-duplicate')] },
        { key: 'b75-a-4', title: 'Product of Array Except Self', difficulty: 'med', links: [lc('product-of-array-except-self')] },
        { key: 'b75-a-5', title: 'Maximum Subarray', difficulty: 'med', links: [lc('maximum-subarray')] },
        { key: 'b75-a-6', title: 'Maximum Product Subarray', difficulty: 'med', links: [lc('maximum-product-subarray')] },
        { key: 'b75-a-7', title: 'Find Minimum in Rotated Sorted Array', difficulty: 'med', links: [lc('find-minimum-in-rotated-sorted-array')] },
        { key: 'b75-a-8', title: 'Search in Rotated Sorted Array', difficulty: 'med', links: [lc('search-in-rotated-sorted-array')] },
        { key: 'b75-a-9', title: '3Sum', difficulty: 'med', links: [lc('3sum')] },
        { key: 'b75-a-10', title: 'Container With Most Water', difficulty: 'med', links: [lc('container-with-most-water')] },
      ] }],
    },
    {
      title: 'Binary',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-b-1', title: 'Sum of Two Integers', difficulty: 'med', links: [lc('sum-of-two-integers')] },
        { key: 'b75-b-2', title: 'Number of 1 Bits', difficulty: 'easy', links: [lc('number-of-1-bits')] },
        { key: 'b75-b-3', title: 'Counting Bits', difficulty: 'easy', links: [lc('counting-bits')] },
        { key: 'b75-b-4', title: 'Missing Number', difficulty: 'easy', links: [lc('missing-number')] },
        { key: 'b75-b-5', title: 'Reverse Bits', difficulty: 'easy', links: [lc('reverse-bits')] },
      ] }],
    },
    {
      title: 'Dynamic Programming',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-dp-1', title: 'Climbing Stairs', difficulty: 'easy', links: [lc('climbing-stairs')] },
        { key: 'b75-dp-2', title: 'Coin Change', difficulty: 'med', links: [lc('coin-change')] },
        { key: 'b75-dp-3', title: 'Longest Increasing Subsequence', difficulty: 'med', links: [lc('longest-increasing-subsequence')] },
        { key: 'b75-dp-4', title: 'Longest Common Subsequence', difficulty: 'med', links: [lc('longest-common-subsequence')] },
        { key: 'b75-dp-5', title: 'Word Break', difficulty: 'med', links: [lc('word-break')] },
        { key: 'b75-dp-6', title: 'Combination Sum IV', difficulty: 'med', links: [lc('combination-sum-iv')] },
        { key: 'b75-dp-7', title: 'House Robber', difficulty: 'med', links: [lc('house-robber')] },
        { key: 'b75-dp-8', title: 'House Robber II', difficulty: 'med', links: [lc('house-robber-ii')] },
        { key: 'b75-dp-9', title: 'Decode Ways', difficulty: 'med', links: [lc('decode-ways')] },
        { key: 'b75-dp-10', title: 'Unique Paths', difficulty: 'med', links: [lc('unique-paths')] },
        { key: 'b75-dp-11', title: 'Jump Game', difficulty: 'med', links: [lc('jump-game')] },
      ] }],
    },
    {
      title: 'Graph',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-g-1', title: 'Clone Graph', difficulty: 'med', links: [lc('clone-graph')] },
        { key: 'b75-g-2', title: 'Course Schedule', difficulty: 'med', links: [lc('course-schedule')] },
        { key: 'b75-g-3', title: 'Pacific Atlantic Water Flow', difficulty: 'med', links: [lc('pacific-atlantic-water-flow')] },
        { key: 'b75-g-4', title: 'Number of Islands', difficulty: 'med', links: [lc('number-of-islands')] },
        { key: 'b75-g-5', title: 'Longest Consecutive Sequence', difficulty: 'med', links: [lc('longest-consecutive-sequence')] },
        { key: 'b75-g-6', title: 'Graph Valid Tree', difficulty: 'med' },
        { key: 'b75-g-7', title: 'Number of Connected Components in an Undirected Graph', difficulty: 'med' },
      ] }],
    },
    {
      title: 'Interval',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-iv-1', title: 'Insert Interval', difficulty: 'med', links: [lc('insert-interval')] },
        { key: 'b75-iv-2', title: 'Merge Intervals', difficulty: 'med', links: [lc('merge-intervals')] },
        { key: 'b75-iv-3', title: 'Non-overlapping Intervals', difficulty: 'med', links: [lc('non-overlapping-intervals')] },
        { key: 'b75-iv-4', title: 'Meeting Rooms', difficulty: 'easy' },
        { key: 'b75-iv-5', title: 'Meeting Rooms II', difficulty: 'med' },
      ] }],
    },
    {
      title: 'Linked List',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-ll-1', title: 'Reverse Linked List', difficulty: 'easy', links: [lc('reverse-linked-list')] },
        { key: 'b75-ll-2', title: 'Linked List Cycle', difficulty: 'easy', links: [lc('linked-list-cycle')] },
        { key: 'b75-ll-3', title: 'Merge Two Sorted Lists', difficulty: 'easy', links: [lc('merge-two-sorted-lists')] },
        { key: 'b75-ll-4', title: 'Remove Nth Node From End', difficulty: 'med', links: [lc('remove-nth-node-from-end-of-list')] },
        { key: 'b75-ll-5', title: 'Reorder List', difficulty: 'med', links: [lc('reorder-list')] },
        { key: 'b75-ll-6', title: 'Merge k Sorted Lists', difficulty: 'hard', links: [lc('merge-k-sorted-lists')] },
      ] }],
    },
    {
      title: 'Matrix',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-mx-1', title: 'Set Matrix Zeroes', difficulty: 'med', links: [lc('set-matrix-zeroes')] },
        { key: 'b75-mx-2', title: 'Spiral Matrix', difficulty: 'med', links: [lc('spiral-matrix')] },
        { key: 'b75-mx-3', title: 'Rotate Image', difficulty: 'med', links: [lc('rotate-image')] },
        { key: 'b75-mx-4', title: 'Word Search', difficulty: 'med', links: [lc('word-search')] },
      ] }],
    },
    {
      title: 'String',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-s-1', title: 'Longest Substring Without Repeating Characters', difficulty: 'med', links: [lc('longest-substring-without-repeating-characters')] },
        { key: 'b75-s-2', title: 'Longest Repeating Character Replacement', difficulty: 'med', links: [lc('longest-repeating-character-replacement')] },
        { key: 'b75-s-3', title: 'Minimum Window Substring', difficulty: 'hard', links: [lc('minimum-window-substring')] },
        { key: 'b75-s-4', title: 'Valid Anagram', difficulty: 'easy', links: [lc('valid-anagram')] },
        { key: 'b75-s-5', title: 'Group Anagrams', difficulty: 'med', links: [lc('group-anagrams')] },
        { key: 'b75-s-6', title: 'Valid Parentheses', difficulty: 'easy', links: [lc('valid-parentheses')] },
        { key: 'b75-s-7', title: 'Valid Palindrome', difficulty: 'easy', links: [lc('valid-palindrome')] },
        { key: 'b75-s-8', title: 'Longest Palindromic Substring', difficulty: 'med', links: [lc('longest-palindromic-substring')] },
        { key: 'b75-s-9', title: 'Palindromic Substrings', difficulty: 'med', links: [lc('palindromic-substrings')] },
        { key: 'b75-s-10', title: 'Encode and Decode Strings', difficulty: 'med' },
      ] }],
    },
    {
      title: 'Tree',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-t-1', title: 'Maximum Depth of Binary Tree', difficulty: 'easy', links: [lc('maximum-depth-of-binary-tree')] },
        { key: 'b75-t-2', title: 'Same Tree', difficulty: 'easy', links: [lc('same-tree')] },
        { key: 'b75-t-3', title: 'Invert Binary Tree', difficulty: 'easy', links: [lc('invert-binary-tree')] },
        { key: 'b75-t-4', title: 'Binary Tree Maximum Path Sum', difficulty: 'hard', links: [lc('binary-tree-maximum-path-sum')] },
        { key: 'b75-t-5', title: 'Binary Tree Level Order Traversal', difficulty: 'med', links: [lc('binary-tree-level-order-traversal')] },
        { key: 'b75-t-6', title: 'Serialize and Deserialize Binary Tree', difficulty: 'hard', links: [lc('serialize-and-deserialize-binary-tree')] },
        { key: 'b75-t-7', title: 'Subtree of Another Tree', difficulty: 'easy', links: [lc('subtree-of-another-tree')] },
        { key: 'b75-t-8', title: 'Construct Binary Tree from Preorder and Inorder', difficulty: 'med', links: [lc('construct-binary-tree-from-preorder-and-inorder-traversal')] },
        { key: 'b75-t-9', title: 'Validate Binary Search Tree', difficulty: 'med', links: [lc('validate-binary-search-tree')] },
        { key: 'b75-t-10', title: 'Kth Smallest Element in a BST', difficulty: 'med', links: [lc('kth-smallest-element-in-a-bst')] },
        { key: 'b75-t-11', title: 'Lowest Common Ancestor of a BST', difficulty: 'med', links: [lc('lowest-common-ancestor-of-a-binary-search-tree')] },
        { key: 'b75-t-12', title: 'Implement Trie (Prefix Tree)', difficulty: 'med', links: [lc('implement-trie-prefix-tree')] },
        { key: 'b75-t-13', title: 'Design Add and Search Words Data Structure', difficulty: 'med', links: [lc('design-add-and-search-words-data-structure')] },
        { key: 'b75-t-14', title: 'Word Search II', difficulty: 'hard', links: [lc('word-search-ii')] },
      ] }],
    },
    {
      title: 'Heap',
      topics: [{ title: 'Core', problems: [
        { key: 'b75-hp-1', title: 'Merge k Sorted Lists', difficulty: 'hard', links: [lc('merge-k-sorted-lists')] },
        { key: 'b75-hp-2', title: 'Top K Frequent Elements', difficulty: 'med', links: [lc('top-k-frequent-elements')] },
        { key: 'b75-hp-3', title: 'Find Median from Data Stream', difficulty: 'hard', links: [lc('find-median-from-data-stream')] },
      ] }],
    },
  ];

  return {
    level: 'blind_75',
    title: 'Blind 75',
    blurb: 'The original 75 must-do LeetCode problems compiled by a Meta engineer — the fastest path to interview readiness.',
    steps,
  };
}

export function countBlind75(): number {
  const s = blind75();
  return s.steps.reduce((n, st) => n + st.topics.reduce((m, t) => m + t.problems.length, 0), 0);
}
