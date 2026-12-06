import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { scanRestrictedFolder } from "../src/extension/restrictedReview";

let temp: string;
beforeEach(async () => { temp = await mkdtemp(path.join(tmpdir(), "guard-restricted-")); });
afterEach(async () => { await rm(temp, { recursive: true, force: true }); });

it("marks a size-limited review as incomplete", async () => {
  await mkdir(path.join(temp, ".vscode"));
  await writeFile(path.join(temp, ".vscode", "settings.json"), " ".repeat(260 * 1024));
  const report = await scanRestrictedFolder(temp);
  expect(report.findings.map((entry) => entry.id)).toContain("WG-SCAN-001");
});
it("does not enter directory links outside the reviewed root", async () => {
  const root = path.join(temp, "sample");
  const outside = path.join(temp, "elsewhere");
  await mkdir(root); await mkdir(outside);
  await writeFile(path.join(outside, "tasks.json"), '{"tasks":[{"type":"shell"}]}');
  await symlink(outside, path.join(root, ".vscode"), process.platform === "win32" ? "junction" : "dir");
  const report = await scanRestrictedFolder(root);
  expect(report.scannedFiles).toEqual([]);
  expect(report.findings.map((entry) => entry.id)).toEqual(["WG-SCAN-001"]);
  expect((await scanRestrictedFolder(path.join(root, ".vscode"))).findings[0].id).toBe("WG-SCAN-001");
});
