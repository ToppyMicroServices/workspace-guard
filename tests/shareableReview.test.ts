import { describe, expect, it } from "vitest";
import type { GithubMetadataScanResult } from "../src/core/githubMetadataScanner";
import { formatShareableReview } from "../src/extension/shareableReview";

describe("shareable JSON and Markdown", () => {
  const finding = {
    id: "WG-WS-001", category: "workspace-settings", severity: "high" as const,
    file: ".vscode/settings.json", line: 4, confidence: "high" as const,
    reason: "MOCK_SECRET", evidence: "C:\\Users\\PrivateUser\\MOCK_SECRET",
    message: "/home/PrivateUser/MOCK_SECRET", suggestedAction: "MOCK_SECRET"
  };
  const reports: GithubMetadataScanResult[] = [{
    rootPath: "/home/PrivateUser/project", scannedFiles: ["/home/PrivateUser/MOCK_SECRET"],
    findings: [finding, { ...finding, severity: "medium", file: "PrivateUser/MOCK_SECRET.code-workspace" }]
  }];
  for (const format of ["json", "md"] as const) {
    it(`keeps actionable locations without copying paths or source values in ${format}`, () => {
      const result = formatShareableReview(reports, "all", format);
      expect(result).not.toMatch(/PrivateUser|MOCK_SECRET|\/home\/|C:\\Users/);
      expect(result).toContain(".vscode/settings.json");
      expect(result).toMatch(/dir-\d+\/file-\d+\.code-workspace/);
      for (const value of ["WG-WS-001", "workspace-settings", "high", "4", "Treat .vscode/settings.json"]) {
        expect(result).toContain(value);
      }
      const filtered = formatShareableReview(reports, "medium", format);
      expect(filtered).toContain("High Risk");
      expect(filtered).not.toContain(format === "json" ? '"severity": "high"' : "[high]");
    });
  }
});
