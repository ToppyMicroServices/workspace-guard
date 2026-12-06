import { mkdtemp, mkdir, open, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { matchesOpenedEntry, scanRestrictedFolder } from "../src/extension/restrictedReview";

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, open: vi.fn(fs.open) };
});
let temp: string;
beforeEach(async () => { temp = await mkdtemp(path.join(tmpdir(), "guard-restricted-")); });
afterEach(async () => { vi.mocked(open).mockReset(); await rm(temp, { recursive: true, force: true }); });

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

it("rejects a descriptor belonging to a different synthetic file before reading", async () => {
  const first = path.join(temp, "one");
  const second = path.join(temp, "two");
  await writeFile(first, "");
  await writeFile(second, "");
  const handle = await open(first, "r");
  try {
    const identity = await handle.stat({ bigint: true });
    expect(await matchesOpenedEntry(first, identity, async () => {})).toBe(true);
    expect(await matchesOpenedEntry(second, identity, async () => {})).toBe(false);
  } finally { await handle.close(); }
});

it("keeps empty, incomplete and user-excluded nested scopes distinct", async () => {
  expect((await scanRestrictedFolder(temp)).findings).toEqual([]);
  expect((await scanRestrictedFolder(path.join(temp, "missing"))).findings[0].id).toBe("WG-SCAN-001");
  const excluded = path.join(temp, ".vscode");
  await mkdir(excluded);
  await writeFile(path.join(excluded, "settings.json"), '{"code-runner.executorMap": {}}');
  const partial = await scanRestrictedFolder(temp, [excluded]);
  expect(partial.scannedFiles).toEqual([]);
  expect(partial.findings.map((finding) => finding.id)).toEqual(["WG-SCAN-001"]);
  expect((await scanRestrictedFolder(excluded, [excluded])).findings[0].id).toBe("WG-SCAN-001");
});

it("does not confuse differently cased exclusions on case-sensitive systems", async () => {
  const selected = path.join(temp, "Example");
  await mkdir(path.join(selected, ".vscode"), { recursive: true });
  await writeFile(path.join(selected, ".vscode", "settings.json"), "{}");
  const result = await scanRestrictedFolder(selected, [path.join(temp, "example")]);
  if (process.platform === "linux") {
    expect(result.scannedFiles).toEqual([".vscode/settings.json"]);
  } else {
    expect(result.findings.map((finding) => finding.id)).toEqual(["WG-SCAN-001"]);
  }
});


it.each(["ENOENT", "EACCES"])("retains readable findings alongside a per-file %s coverage warning", async (code) => {
  const original = (await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises")).open;
  await mkdir(path.join(temp, ".github", "workflows"), { recursive: true });
  await mkdir(path.join(temp, ".vscode"));
  await writeFile(path.join(temp, ".github", "workflows", "unavailable.yml"), "name: unavailable");
  await writeFile(path.join(temp, ".vscode", "tasks.json"), "{}");
  await writeFile(path.join(temp, ".vscode", "settings.json"), '{"code-runner.executorMap": {}}');
  vi.mocked(open).mockImplementation((file, ...args) => {
    if (typeof file === "string" && ["unavailable.yml", "tasks.json"].includes(path.basename(file))) {
      return Promise.reject(Object.assign(new Error("synthetic unavailable file"), { code }));
    }
    return original(file, ...args);
  });
  const report = await scanRestrictedFolder(temp);
  expect(report.scannedFiles).toEqual([".vscode/settings.json"]);
  expect(report.findings.map((entry) => entry.id)).toEqual(["WG-WS-001", "WG-SCAN-001"]);
});
