process.env.DATABASE_URL = 'postgresql://overlay:overlay@localhost:5432/overlay';
(async () => {
  const { AiRagService } = await import('../../src/services/ai-rag/ai-rag.service');
  const hits = await AiRagService.retrieve('find two numbers that add up to the target using a hash map of complements', 3);
  for (const h of hits) console.log(h.score.toFixed(4), h.sourceType, h.sourceId);
  process.exit(0);
})();
