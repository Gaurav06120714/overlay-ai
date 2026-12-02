import prisma from '../lib/prisma';
import { JudgeService } from './judge.service';
import { buildSheet, GATED_LEVELS, LEVELS, countProblems, type Level } from '../data/roadmap/sheets';
import { GATES, getGatePublic } from '../data/roadmap/gate';
import { buildSheetById, getSheetRegistry, countSheetProblems } from '../data/roadmap/registry';

const isLevel = (l: string): l is Level => (LEVELS as readonly string[]).includes(l);
const gated = (level: string) => (GATED_LEVELS as readonly string[]).includes(level);

export class RoadmapService {
  static async getProfile(userId: string) {
    const p = await prisma.roadmapProfile.findUnique({ where: { userId } });
    return p ?? (await prisma.roadmapProfile.create({ data: { userId } }));
  }

  /** Beginner/intermediate are open; gated levels need the level in unlockedLevels. */
  static isUnlocked(unlockedLevels: string[], level: string): boolean {
    return !gated(level) || unlockedLevels.includes(level);
  }

  static async setProfile(userId: string, prefLang: string, level: string, activeSheet?: string) {
    if (!isLevel(level)) throw Object.assign(new Error('Invalid level'), { status: 400 });
    const data: Record<string, unknown> = { prefLang, level };
    if (activeSheet) data.activeSheet = activeSheet;
    return prisma.roadmapProfile.upsert({
      where: { userId },
      create: { userId, prefLang, level, ...(activeSheet ? { activeSheet } : {}) },
      update: data,
    });
  }

  static async getProgress(userId: string): Promise<string[]> {
    const rows = await prisma.roadmapProgress.findMany({ where: { userId }, select: { itemKey: true } });
    return rows.map((r) => r.itemKey);
  }

  static async toggleProgress(userId: string, itemKey: string, done: boolean) {
    if (done) {
      await prisma.roadmapProgress.upsert({
        where: { userId_itemKey: { userId, itemKey } },
        create: { userId, itemKey },
        update: {},
      });
    } else {
      await prisma.roadmapProgress.deleteMany({ where: { userId, itemKey } });
    }
    return { itemKey, done };
  }

  /** Get a sheet — supports both the leveled GFG sheet and flat custom sheets via registry. */
  static getSheet(level: string, prefLang = 'python', activeSheet = 'gfg_core') {
    return buildSheetById(activeSheet, level, prefLang);
  }

  /** Get available sheets for the selection UI. */
  static getSheetRegistry(prefLang = 'python') {
    return getSheetRegistry(prefLang);
  }

  static levelsOverview(unlockedLevels: string[], prefLang = 'python') {
    return LEVELS.map((id) => ({
      id,
      title: buildSheet(id, prefLang)!.title,
      total: countProblems(id, prefLang),
      gated: gated(id),
      locked: !this.isUnlocked(unlockedLevels, id),
    }));
  }

  static getGate(level: string) {
    return getGatePublic(level);
  }

  /** Grade the gate: score = correct MCQs + (coding all-pass ? 1 : 0). Unlocks on pass. */
  static async gradeGate(
    userId: string,
    level: string,
    body: { mcqAnswers: number[]; code: string; lang: string },
  ) {
    const gate = GATES[level];
    if (!gate) throw Object.assign(new Error('No gate test for this level'), { status: 400 });

    const answers = Array.isArray(body.mcqAnswers) ? body.mcqAnswers : [];
    const mcqCorrect = gate.mcqs.reduce((n, m, i) => n + (answers[i] === m.answer ? 1 : 0), 0);

    let codePass = false;
    let codeDetail = 'not attempted';
    if (typeof body.code === 'string' && body.code.trim()) {
      try {
        const { cases } = await JudgeService.run(body.lang || 'python', body.code, gate.coding.tests);
        codePass = cases.length > 0 && cases.every((c) => c.pass);
        codeDetail = `${cases.filter((c) => c.pass).length}/${cases.length} tests passed`;
      } catch {
        codeDetail = 'judge error';
      }
    }

    const score = mcqCorrect + (codePass ? 1 : 0);
    const passed = score >= gate.passScore;

    if (passed) {
      await prisma.roadmapProfile.update({
        where: { userId },
        data: { unlockedLevels: { push: level }, level },
      }).catch(async () => {
        // Profile may not exist yet (user hit the gate before onboarding).
        await prisma.roadmapProfile.upsert({
          where: { userId },
          create: { userId, level, unlockedLevels: [level] },
          update: { unlockedLevels: { push: level }, level },
        });
      });
    }

    return { passed, score, max: gate.mcqs.length + 1, mcqCorrect, codePass, codeDetail, threshold: gate.passScore };
  }
}
