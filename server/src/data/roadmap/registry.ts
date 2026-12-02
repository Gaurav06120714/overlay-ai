// Sheet registry — the single lookup for all available DSA sheets.
// Each sheet is lazy-built so we don't hold all sheets in memory at once.

import type { Sheet } from './sheets';
import { buildSheet as buildGfgSheet, countProblems as countGfg } from './sheets';
import { striverSDE, countStriverSDE } from './striver_sde';
import { neetcode150, countNeetcode150 } from './neetcode_150';
import { blind75, countBlind75 } from './blind_75';

export type SheetMeta = {
  id: string;
  title: string;
  author: string;
  description: string;
  totalProblems: number;
  /** If true, this sheet uses levels (beginner/intermediate/pro). Otherwise it's a flat list. */
  leveled: boolean;
};

/** Build the sheet data for a given sheet ID + optional level/lang. */
export function buildSheetById(
  sheetId: string,
  level?: string,
  prefLang = 'python',
): Sheet | null {
  switch (sheetId) {
    case 'gfg_core':
      return buildGfgSheet(level || 'beginner', prefLang);
    case 'striver_sde':
      return striverSDE();
    case 'neetcode_150':
      return neetcode150();
    case 'blind_75':
      return blind75();
    default:
      return null;
  }
}

/** All available sheets with metadata for the selection UI. */
export function getSheetRegistry(prefLang = 'python'): SheetMeta[] {
  return [
    {
      id: 'gfg_core',
      title: 'Complete DSA Guide',
      author: 'Overlay (GFG-based)',
      description:
        'A structured beginner-to-pro curriculum modelled on the GeeksforGeeks 5-phase path. Language-adaptive prerequisites and library steps. Includes a placement test to unlock the Pro level.',
      totalProblems: countGfg('beginner', prefLang) + countGfg('intermediate', prefLang) + countGfg('pro', prefLang),
      leveled: true,
    },
    {
      id: 'striver_sde',
      title: "Striver's SDE Sheet",
      author: 'takeUforward (Raj Vikramaditya)',
      description:
        '9-day intensive SDE interview prep — arrays, hashing, linked lists, stacks, trees, graphs & DP. Covers the most frequently asked problems at top companies.',
      totalProblems: countStriverSDE(),
      leveled: false,
    },
    {
      id: 'neetcode_150',
      title: 'NeetCode 150',
      author: 'neetcode.io',
      description:
        '150 problems organised by pattern — arrays, two pointers, sliding window, stack, binary search, linked lists, trees, heaps, backtracking, graphs, DP, greedy, intervals, bit manipulation & tries.',
      totalProblems: countNeetcode150(),
      leveled: false,
    },
    {
      id: 'blind_75',
      title: 'Blind 75',
      author: 'Yangshun (ex-Meta)',
      description:
        'The original 75 must-do LeetCode problems compiled by a Meta engineer — the fastest path to interview readiness. Compact and high-signal.',
      totalProblems: countBlind75(),
      leveled: false,
    },
  ];
}

/** Count total problems for a sheet. */
export function countSheetProblems(sheetId: string, prefLang = 'python'): number {
  const meta = getSheetRegistry(prefLang).find((m) => m.id === sheetId);
  return meta?.totalProblems ?? 0;
}
