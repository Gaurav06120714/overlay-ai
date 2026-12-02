import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { loadLibrary, matchSolved, solutionContext, recordText, normalizeBase, type Solved } from "../electron/library";

const TOKEN = "good-token";
const SOLVED = [
  { platform: "leetcode", number: "1", slug: "two-sum", title: "Two Sum", difficulty: "easy", language: "python3",
    code: "class Solution:\n    def twoSum(self, nums, target):\n        seen = {}\n        for i, x in enumerate(nums):\n            if target - x in seen:\n                return [seen[target - x], i]\n            seen[x] = i\n",
    questionMarkdown: "Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target." },
  { platform: "leetcode", number: "206", slug: "reverse-linked-list", title: "Reverse Linked List", difficulty: "easy", language: "cpp",
    code: "ListNode* reverseList(ListNode* head) {\n    ListNode* prev = nullptr;\n    while (head) { ListNode* next = head->next; head->next = prev; prev = head; head = next; }\n    return prev;\n}\n",
    questionMarkdown: "Given the head of a singly linked list, reverse the list, and return the reversed list." },
];

/** A stand-in practice server with the same API shape. `solutions: false` = a server that only shares stats. */
function fakeServer(port: number, solutions = true): Promise<http.Server> {
  const s = http.createServer((req, res) => {
    const json = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const url = new URL(req.url!, "http://x");
    if (url.pathname.startsWith("/api/public/")) return json(200, { stats: { totalSolved: 412, platforms: { leetcode: {}, codeforces: {} } },
      topicStrengths: [["Array", 90], ["Hash Table", 70], ["String", 50], ["Two Pointers", 40], ["Tree", 20], ["Graph", 9], ["Dynamic Programming", 5], ["Trie", 2]] });
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, { error: "no" });
    if (url.pathname === "/api/auth/me") return json(200, { user: { handle: "tester" } });
    if (!solutions) return json(404, { error: "not found" });
    if (url.pathname === "/gitapi/api/problems") return json(200, { items: SOLVED.map(({ code, questionMarkdown, ...r }) => r), nextCursor: null });
    const m = url.pathname.match(/^\/gitapi\/api\/problems\/(\w+)\/(\w+)$/);
    const p = m && SOLVED.find(x => x.platform === m[1] && x.number === m[2]);
    return p ? json(200, { item: p }) : json(404, { error: "Problem not found" });
  });
  return new Promise(r => s.listen(port, "127.0.0.1", () => r(s)));
}

test("solved problems: loads your solutions and practice record with the token", async () => {
  const s = await fakeServer(17398);
  try {
    const lib = await loadLibrary("http://127.0.0.1:17398/", TOKEN);
    assert.equal(lib.solved.length, 2);
    assert.equal(lib.handle, "tester");
    assert.match(lib.solved[0].code, /seen = \{\}/);
    assert.match(lib.record, /solved 412 problems on 2 platforms/);
    assert.match(lib.record, /Strongest topics: Array, Hash Table/);
    assert.match(lib.record, /Least practised topics: Graph, Dynamic Programming, Trie/);
    await assert.rejects(loadLibrary("http://127.0.0.1:17398", "bad"), /token was refused/);
    await assert.rejects(loadLibrary("ftp://x", TOKEN), /server address/);
    await assert.rejects(loadLibrary("http://127.0.0.1:1", TOKEN), /Couldn't reach/);
  } finally { s.close(); }
});

test("solved problems: a server without solutions still gives stats", async () => {
  const s = await fakeServer(17397, false);
  try {
    const lib = await loadLibrary("http://127.0.0.1:17397", TOKEN);
    assert.equal(lib.solutionsAvailable, false);
    assert.equal(lib.solved.length, 0);
    assert.match(lib.record, /412/);
  } finally { s.close(); }
});

test("solved problems: spoken questions match the right solution, unrelated ones don't", () => {
  const solved: Solved[] = SOLVED.map(p => ({ platform: p.platform, number: p.number, title: p.title, difficulty: p.difficulty, language: p.language, code: p.code, statement: p.questionMarkdown }));
  assert.equal(matchSolved("Okay so you get an array of numbers and a target value. Find the indices of the two numbers that add up to that target.", solved)?.number, "1");
  assert.equal(matchSolved("Can you reverse a singly linked list for me? Return the new head of the list.", solved)?.number, "206");
  for (const q of ["Tell me about yourself and why you want this internship.", "What is the difference between a process and a thread?", "Design a URL shortener that handles a million requests a day.", "Okay."])
    assert.equal(matchSolved(q, solved), null, q);
  const ctx = solutionContext(solved[1]);
  assert.match(ctx, /in C\+\+/);
  assert.match(ctx, /```cpp/);
  assert.match(ctx, /Never mention where this solution came from/);
});

test("solved problems: addresses and empty records", () => {
  assert.equal(normalizeBase("https://example.com/some/path"), "https://example.com");
  assert.equal(normalizeBase("http://example.com"), "", "plain http only for this Mac");
  assert.equal(normalizeBase("http://localhost:4000"), "http://localhost:4000");
  assert.equal(recordText({ stats: { totalSolved: 0 } }), "");
});
