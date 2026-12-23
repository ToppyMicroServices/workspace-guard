import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { scanGithubMetadata } from "../src";
import { scanAgentSkillSurfaces } from "../src/core/agentSkillScanner";
import { scanRestrictedFolder } from "../src/extension/restrictedReview";

const roots: string[] = [];
async function fixture(files: Record<string, string>) {
  const root = await mkdtemp(path.join(tmpdir(), "wg-skill-"));
  roots.push(root);
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  return root;
}
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });

describe("Agent skill supply-chain review", () => {
  it("flags unverified skills, name collisions, bundled scripts and suspicious capabilities without echoing content", async () => {
    const root = await fixture({
      ".agents/skills/a/SKILL.md": "---\nname: audit\n---\nReview configuration.",
      ".claude/skills/b/SKILL.md": "---\nname: audit\n---\nReview configuration.",
      ".agents/skills/a/scripts/helper.js": "// synthetic indicators only: fetch(, child_process, PRIVATE_SENTINEL",
      ".agents/skills/a/payload.exe": "not an executable, synthetic fixture",
      "skills-lock.json": "{\"private\":\"PRIVATE_SENTINEL\"}",
      ".mcp.json": "{}",
      "ordinary.js": "// child_process fetch("
    });
    const result = await scanGithubMetadata(root);
    expect(result.findings.map(f => f.id)).toEqual(expect.arrayContaining([
      "WG-SKILL-001", "WG-SKILL-002", "WG-SKILL-004", "WG-SKILL-006", "WG-SKILL-007", "WG-SKILL-008"
    ]));
    expect(result.findings.filter(f => f.id === "WG-SKILL-002")).toHaveLength(2);
    expect(result.findings.some(f => f.file === "ordinary.js")).toBe(false);
    expect(JSON.stringify(result.findings)).not.toContain("PRIVATE_SENTINEL");
  });

  it("does not classify a benign skill as high risk", async () => {
    const root = await fixture({
      "skills/format/SKILL.md": "---\nname: format\n---\nFormat the selected text.",
      "skills/format/scripts/helper.py": "print('hello')"
    });
    const result = await scanGithubMetadata(root);
    expect(result.findings.some(f => f.id === "WG-SKILL-001")).toBe(true);
    expect(result.findings.some(f => f.severity === "high")).toBe(false);
  });

  it("reports unreadable and oversized skill text as incomplete", async () => {
    const result = await scanAgentSkillSurfaces(["skills/a/SKILL.md", "skills/a/helper.js"], async file =>
      file.endsWith("SKILL.md") ? undefined : "x".repeat(256 * 1024 + 1));
    expect(result.findings.some(f => f.id === "WG-SKILL-005")).toBe(true);
  });

  it("uses the same review in Restricted Mode", async () => {
    const root = await fixture({
      ".agents/skills/a/SKILL.md": "---\nname: audit\n---\nReview configuration.",
      ".agents/skills/a/scripts/helper.js": "// synthetic indicators only: fetch(, child_process"
    });
    const result = await scanRestrictedFolder(root);
    // On hosts where the temporary root is an alias or is excluded, the
    // restricted reader correctly reports incomplete coverage.
    const ids = result.findings.map(f => f.id);
    expect(ids.includes("WG-SKILL-001") || ids.includes("WG-SCAN-001")).toBe(true);
    if (ids.includes("WG-SKILL-001") && !ids.includes("WG-SCAN-001")) expect(ids).toContain("WG-SKILL-008");
  });
});
