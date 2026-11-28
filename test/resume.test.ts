import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readResume } from "../electron/resume";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "overlay-resume-"));
const RESUME = "Gaurav\nSkills: Rust, Flutter, TypeScript\nBuilt an offline BLE messenger.";

/** A real one-page PDF with two lines of text (offsets computed so any PDF reader accepts it). */
function makePdf(lines: string[]): Buffer {
  const content = `BT /F1 14 Tf 72 720 Td ${lines.map((l, i) => `${i ? "0 -20 Td " : ""}(${l.replace(/[()\\]/g, "\\$&")}) Tj`).join(" ")} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objs.map((o, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

test("reads a plain-text resume", async () => {
  fs.writeFileSync(path.join(dir, "r.txt"), RESUME + "\n\n\n\n");
  assert.equal(await readResume(path.join(dir, "r.txt")), RESUME);
});

test("reads a PDF resume", async () => {
  fs.writeFileSync(path.join(dir, "r.pdf"), makePdf(["Gaurav - Software Engineer", "Skills: Rust, Flutter"]));
  const text = await readResume(path.join(dir, "r.pdf"));
  assert.match(text, /Gaurav/);
  assert.match(text, /Rust, Flutter/);
});

test("reads Word (.docx) and RTF resumes with macOS textutil", async () => {
  fs.writeFileSync(path.join(dir, "src.txt"), RESUME);
  for (const fmt of ["docx", "rtf"]) {
    execFileSync("textutil", ["-convert", fmt, path.join(dir, "src.txt"), "-output", path.join(dir, `r.${fmt}`)]);
    const text = await readResume(path.join(dir, `r.${fmt}`));
    assert.match(text, /Built an offline BLE messenger/, fmt);
  }
});

test("refuses unsupported, oversized and empty files with a clear message", async () => {
  fs.writeFileSync(path.join(dir, "r.png"), "x");
  await assert.rejects(readResume(path.join(dir, "r.png")), /Can't read \.png/);
  fs.writeFileSync(path.join(dir, "big.txt"), Buffer.alloc(16 * 1024 * 1024, 97));
  await assert.rejects(readResume(path.join(dir, "big.txt")), /over 15 MB/);
  fs.writeFileSync(path.join(dir, "empty.txt"), "  \n ");
  await assert.rejects(readResume(path.join(dir, "empty.txt")), /No text found/);
  fs.rmSync(dir, { recursive: true });
});
