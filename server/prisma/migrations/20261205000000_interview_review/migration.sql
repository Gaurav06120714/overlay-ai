-- AlterTable: a mock interview's review (score, verdict, the week's plan)
ALTER TABLE "interview_sessions" ADD COLUMN "review" JSONB;
