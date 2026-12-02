// Striver's SDE Sheet — 191 curated problems for SDE interview prep.
// Organised into 9 days/steps with topic-wise grouping.
// `key` prefix: `str-` to avoid collisions with the GFG core sheet.

import type { Sheet, SheetStep } from './sheets';

const lc = (slug: string) => ({ label: 'LeetCode', url: `https://leetcode.com/problems/${slug}/` });

export function striverSDE(): Sheet {
  const steps: SheetStep[] = [
    {
      title: 'Day 1 · Arrays I',
      topics: [{ title: 'Core', problems: [
        { key: 'str-a1-1', title: 'Set Matrix Zeroes', difficulty: 'med', links: [lc('set-matrix-zeroes')] },
        { key: 'str-a1-2', title: 'Pascal\'s Triangle', difficulty: 'easy', links: [lc('pascals-triangle')] },
        { key: 'str-a1-3', title: 'Next Permutation', difficulty: 'med', links: [lc('next-permutation')] },
        { key: 'str-a1-4', title: 'Maximum Subarray (Kadane\'s)', difficulty: 'med', links: [lc('maximum-subarray')] },
        { key: 'str-a1-5', title: 'Sort Colors (Dutch National Flag)', difficulty: 'med', links: [lc('sort-colors')] },
        { key: 'str-a1-6', title: 'Best Time to Buy and Sell Stock', difficulty: 'easy', links: [lc('best-time-to-buy-and-sell-stock')] },
      ] }],
    },
    {
      title: 'Day 2 · Arrays II',
      topics: [{ title: 'Core', problems: [
        { key: 'str-a2-1', title: 'Rotate Image', difficulty: 'med', links: [lc('rotate-image')] },
        { key: 'str-a2-2', title: 'Merge Intervals', difficulty: 'med', links: [lc('merge-intervals')] },
        { key: 'str-a2-3', title: 'Merge Sorted Array', difficulty: 'easy', links: [lc('merge-sorted-array')] },
        { key: 'str-a2-4', title: 'Find the Duplicate Number', difficulty: 'med', links: [lc('find-the-duplicate-number')] },
        { key: 'str-a2-5', title: 'Missing Number', difficulty: 'easy', links: [lc('missing-number')] },
        { key: 'str-a2-6', title: 'Count Inversions (Merge Sort)', difficulty: 'hard' },
      ] }],
    },
    {
      title: 'Day 3 · Arrays III & Math',
      topics: [
        { title: 'Arrays', problems: [
          { key: 'str-a3-1', title: 'Search a 2D Matrix', difficulty: 'med', links: [lc('search-a-2d-matrix')] },
          { key: 'str-a3-2', title: 'Pow(x, n)', difficulty: 'med', links: [lc('powx-n')] },
          { key: 'str-a3-3', title: 'Majority Element (>N/2)', difficulty: 'easy', links: [lc('majority-element')] },
          { key: 'str-a3-4', title: 'Majority Element II (>N/3)', difficulty: 'med', links: [lc('majority-element-ii')] },
        ] },
        { title: 'Math', problems: [
          { key: 'str-a3-5', title: 'Unique Paths', difficulty: 'med', links: [lc('unique-paths')] },
          { key: 'str-a3-6', title: 'Reverse Pairs', difficulty: 'hard', links: [lc('reverse-pairs')] },
        ] },
      ],
    },
    {
      title: 'Day 4 · Hashing & Two Pointer',
      topics: [
        { title: 'Hashing', problems: [
          { key: 'str-h-1', title: 'Two Sum', difficulty: 'easy', links: [lc('two-sum')] },
          { key: 'str-h-2', title: '4Sum', difficulty: 'med', links: [lc('4sum')] },
          { key: 'str-h-3', title: 'Longest Consecutive Sequence', difficulty: 'med', links: [lc('longest-consecutive-sequence')] },
          { key: 'str-h-4', title: 'Largest Subarray with 0 Sum', difficulty: 'med' },
          { key: 'str-h-5', title: 'Count Subarrays with XOR = K', difficulty: 'med' },
        ] },
        { title: 'Two Pointer', problems: [
          { key: 'str-tp-1', title: '3Sum', difficulty: 'med', links: [lc('3sum')] },
          { key: 'str-tp-2', title: 'Trapping Rain Water', difficulty: 'hard', links: [lc('trapping-rain-water')] },
          { key: 'str-tp-3', title: 'Remove Duplicates from Sorted Array', difficulty: 'easy', links: [lc('remove-duplicates-from-sorted-array')] },
          { key: 'str-tp-4', title: 'Max Consecutive Ones', difficulty: 'easy', links: [lc('max-consecutive-ones')] },
        ] },
      ],
    },
    {
      title: 'Day 5 · Linked List',
      topics: [{ title: 'Core', problems: [
        { key: 'str-ll-1', title: 'Reverse Linked List', difficulty: 'easy', links: [lc('reverse-linked-list')] },
        { key: 'str-ll-2', title: 'Middle of the Linked List', difficulty: 'easy', links: [lc('middle-of-the-linked-list')] },
        { key: 'str-ll-3', title: 'Merge Two Sorted Lists', difficulty: 'easy', links: [lc('merge-two-sorted-lists')] },
        { key: 'str-ll-4', title: 'Remove Nth Node From End', difficulty: 'med', links: [lc('remove-nth-node-from-end-of-list')] },
        { key: 'str-ll-5', title: 'Add Two Numbers', difficulty: 'med', links: [lc('add-two-numbers')] },
        { key: 'str-ll-6', title: 'Delete Node in a Linked List', difficulty: 'med', links: [lc('delete-node-in-a-linked-list')] },
        { key: 'str-ll-7', title: 'Linked List Cycle', difficulty: 'easy', links: [lc('linked-list-cycle')] },
        { key: 'str-ll-8', title: 'Linked List Cycle II (start node)', difficulty: 'med', links: [lc('linked-list-cycle-ii')] },
        { key: 'str-ll-9', title: 'Intersection of Two Linked Lists', difficulty: 'easy', links: [lc('intersection-of-two-linked-lists')] },
        { key: 'str-ll-10', title: 'Palindrome Linked List', difficulty: 'easy', links: [lc('palindrome-linked-list')] },
        { key: 'str-ll-11', title: 'Reverse Nodes in k-Group', difficulty: 'hard', links: [lc('reverse-nodes-in-k-group')] },
        { key: 'str-ll-12', title: 'Flatten a Multilevel Doubly Linked List', difficulty: 'med', links: [lc('flatten-a-multilevel-doubly-linked-list')] },
        { key: 'str-ll-13', title: 'Rotate List', difficulty: 'med', links: [lc('rotate-list')] },
        { key: 'str-ll-14', title: 'Copy List with Random Pointer', difficulty: 'med', links: [lc('copy-list-with-random-pointer')] },
      ] }],
    },
    {
      title: 'Day 6 · Stacks & Queues',
      topics: [{ title: 'Core', problems: [
        { key: 'str-sq-1', title: 'Valid Parentheses', difficulty: 'easy', links: [lc('valid-parentheses')] },
        { key: 'str-sq-2', title: 'Min Stack', difficulty: 'med', links: [lc('min-stack')] },
        { key: 'str-sq-3', title: 'Next Greater Element I', difficulty: 'easy', links: [lc('next-greater-element-i')] },
        { key: 'str-sq-4', title: 'Next Greater Element II', difficulty: 'med', links: [lc('next-greater-element-ii')] },
        { key: 'str-sq-5', title: 'LRU Cache', difficulty: 'med', links: [lc('lru-cache')] },
        { key: 'str-sq-6', title: 'LFU Cache', difficulty: 'hard', links: [lc('lfu-cache')] },
        { key: 'str-sq-7', title: 'Largest Rectangle in Histogram', difficulty: 'hard', links: [lc('largest-rectangle-in-histogram')] },
        { key: 'str-sq-8', title: 'Sliding Window Maximum', difficulty: 'hard', links: [lc('sliding-window-maximum')] },
        { key: 'str-sq-9', title: 'Online Stock Span', difficulty: 'med', links: [lc('online-stock-span')] },
        { key: 'str-sq-10', title: 'Celebrity Problem / Stack Sorting', difficulty: 'med' },
      ] }],
    },
    {
      title: 'Day 7 · Trees',
      topics: [{ title: 'Core', problems: [
        { key: 'str-t-1', title: 'Binary Tree Inorder Traversal', difficulty: 'easy', links: [lc('binary-tree-inorder-traversal')] },
        { key: 'str-t-2', title: 'Binary Tree Preorder Traversal', difficulty: 'easy', links: [lc('binary-tree-preorder-traversal')] },
        { key: 'str-t-3', title: 'Binary Tree Postorder Traversal', difficulty: 'easy', links: [lc('binary-tree-postorder-traversal')] },
        { key: 'str-t-4', title: 'Binary Tree Level Order Traversal', difficulty: 'med', links: [lc('binary-tree-level-order-traversal')] },
        { key: 'str-t-5', title: 'Maximum Depth of Binary Tree', difficulty: 'easy', links: [lc('maximum-depth-of-binary-tree')] },
        { key: 'str-t-6', title: 'Balanced Binary Tree', difficulty: 'easy', links: [lc('balanced-binary-tree')] },
        { key: 'str-t-7', title: 'Diameter of Binary Tree', difficulty: 'easy', links: [lc('diameter-of-binary-tree')] },
        { key: 'str-t-8', title: 'Binary Tree Maximum Path Sum', difficulty: 'hard', links: [lc('binary-tree-maximum-path-sum')] },
        { key: 'str-t-9', title: 'Same Tree', difficulty: 'easy', links: [lc('same-tree')] },
        { key: 'str-t-10', title: 'Binary Tree Zigzag Level Order Traversal', difficulty: 'med', links: [lc('binary-tree-zigzag-level-order-traversal')] },
        { key: 'str-t-11', title: 'Lowest Common Ancestor of a Binary Tree', difficulty: 'med', links: [lc('lowest-common-ancestor-of-a-binary-tree')] },
        { key: 'str-t-12', title: 'Construct Binary Tree from Preorder and Inorder', difficulty: 'med', links: [lc('construct-binary-tree-from-preorder-and-inorder-traversal')] },
        { key: 'str-t-13', title: 'Symmetric Tree', difficulty: 'easy', links: [lc('symmetric-tree')] },
        { key: 'str-t-14', title: 'Flatten Binary Tree to Linked List', difficulty: 'med', links: [lc('flatten-binary-tree-to-linked-list')] },
        { key: 'str-t-15', title: 'Validate Binary Search Tree', difficulty: 'med', links: [lc('validate-binary-search-tree')] },
        { key: 'str-t-16', title: 'Kth Smallest Element in a BST', difficulty: 'med', links: [lc('kth-smallest-element-in-a-bst')] },
        { key: 'str-t-17', title: 'Serialize and Deserialize Binary Tree', difficulty: 'hard', links: [lc('serialize-and-deserialize-binary-tree')] },
      ] }],
    },
    {
      title: 'Day 8 · Graphs',
      topics: [{ title: 'Core', problems: [
        { key: 'str-g-1', title: 'Number of Islands', difficulty: 'med', links: [lc('number-of-islands')] },
        { key: 'str-g-2', title: 'Clone Graph', difficulty: 'med', links: [lc('clone-graph')] },
        { key: 'str-g-3', title: 'Course Schedule', difficulty: 'med', links: [lc('course-schedule')] },
        { key: 'str-g-4', title: 'Course Schedule II (Topo Sort)', difficulty: 'med', links: [lc('course-schedule-ii')] },
        { key: 'str-g-5', title: 'Word Ladder', difficulty: 'hard', links: [lc('word-ladder')] },
        { key: 'str-g-6', title: 'Pacific Atlantic Water Flow', difficulty: 'med', links: [lc('pacific-atlantic-water-flow')] },
        { key: 'str-g-7', title: 'Network Delay Time (Dijkstra)', difficulty: 'med', links: [lc('network-delay-time')] },
        { key: 'str-g-8', title: 'Graph Valid Tree', difficulty: 'med' },
      ] }],
    },
    {
      title: 'Day 9 · Dynamic Programming',
      topics: [{ title: 'Core', problems: [
        { key: 'str-dp-1', title: 'Climbing Stairs', difficulty: 'easy', links: [lc('climbing-stairs')] },
        { key: 'str-dp-2', title: 'Coin Change', difficulty: 'med', links: [lc('coin-change')] },
        { key: 'str-dp-3', title: 'Longest Increasing Subsequence', difficulty: 'med', links: [lc('longest-increasing-subsequence')] },
        { key: 'str-dp-4', title: 'Longest Common Subsequence', difficulty: 'med', links: [lc('longest-common-subsequence')] },
        { key: 'str-dp-5', title: '0/1 Knapsack Problem', difficulty: 'med' },
        { key: 'str-dp-6', title: 'Edit Distance', difficulty: 'hard', links: [lc('edit-distance')] },
        { key: 'str-dp-7', title: 'Maximum Product Subarray', difficulty: 'med', links: [lc('maximum-product-subarray')] },
        { key: 'str-dp-8', title: 'Word Break', difficulty: 'med', links: [lc('word-break')] },
        { key: 'str-dp-9', title: 'Partition Equal Subset Sum', difficulty: 'med', links: [lc('partition-equal-subset-sum')] },
        { key: 'str-dp-10', title: 'Matrix Chain Multiplication', difficulty: 'hard' },
        { key: 'str-dp-11', title: 'House Robber', difficulty: 'med', links: [lc('house-robber')] },
        { key: 'str-dp-12', title: 'Decode Ways', difficulty: 'med', links: [lc('decode-ways')] },
      ] }],
    },
  ];

  return {
    level: 'striver_sde',
    title: 'Striver SDE Sheet',
    blurb: '9-day intensive SDE interview prep covering arrays, linked lists, trees, graphs, DP and more — curated by takeUforward.',
    steps,
  };
}

export function countStriverSDE(): number {
  const s = striverSDE();
  return s.steps.reduce((n, st) => n + st.topics.reduce((m, t) => m + t.problems.length, 0), 0);
}
