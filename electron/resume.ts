// Reads a resume file into plain text: PDF via unpdf, Word/RTF/HTML via macOS's built-in textutil.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const RESUME_TYPES = ["pdf", "docx", "doc", "rtf", "odt", "html", "txt", "md"];
const MAX_BYTES = 15 * 1024 * 1024;

export async function readResume(file: string): Promise<string> {
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!RESUME_TYPES.includes(ext)) throw new Error(`Can't read .${ext} files. Use PDF, Word, RTF or text.`);
  if (fs.statSync(file).size > MAX_BYTES) throw new Error("That file is over 15 MB, which is too big for a resume.");

  let text: string;
  if (ext === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf"); // ESM-only package
    const pdf = await getDocumentProxy(new Uint8Array(fs.readFileSync(file)));
    text = (await extractText(pdf, { mergePages: true })).text;
  } else if (ext === "txt" || ext === "md") {
    text = fs.readFileSync(file, "utf8");
  } else {
    text = execFileSync("textutil", ["-convert", "txt", "-stdout", file], { maxBuffer: MAX_BYTES }).toString();
  }
  text = text.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) throw new Error("No text found in that file. If it's a scanned PDF, paste your resume as text instead.");
  return text;
}
