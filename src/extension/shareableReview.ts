import type { GithubMetadataScanResult } from "../core/githubMetadataScanner";
import { buildGithubFindingRemediation } from "./githubRemediation";
import { formatGithubTrustLabel, type GithubReviewSeverityFilter } from "./githubReviewPresentation";
import { summarizeGithubMetadataReports } from "./homeguardExtension";

const publicNames = new Set([
  ".github", ".vscode", ".devcontainer", "workflows", "ISSUE_TEMPLATE", "PULL_REQUEST_TEMPLATE",
  "settings.json", "tasks.json", "launch.json", "extensions.json", "mcp.json",
  "devcontainer.json", "dependabot.yml", "dependabot.yaml", "CODEOWNERS", "latexmkrc", ".latexmkrc"
]);

// Only published interface names survive verbatim. Number other path components
// per workspace so matching locations remain comparable without exposing names.
function relativeLocation(file: string, aliases: Map<string, string>): string {
  const parts = file.split(/[\\/]/);
  return parts.map((part, index) => {
    if (publicNames.has(part)) return part;
    const key = parts.slice(0, index + 1).join("/");
    if (!aliases.has(key)) {
      const suffix = /\.(yml|yaml|json|md|tex|bib|bst|cls|sty|code-workspace)$/i.exec(part)?.[0].toLowerCase() ?? "";
      const isFile = index === parts.length - 1;
      aliases.set(key, (isFile ? "file-" : "dir-") + (aliases.size + 1) + (isFile ? suffix : ""));
    }
    return aliases.get(key)!;
  }).join("/");
}

export function formatShareableReview(
  reports: GithubMetadataScanResult[], filter: GithubReviewSeverityFilter, format: "json" | "md"
): string {
  const trust = formatGithubTrustLabel(summarizeGithubMetadataReports(reports));
  const workspaces = reports.map((report, index) => {
    const aliases = new Map<string, string>();
    const findings = report.findings.map((finding) => {
      const remediation = buildGithubFindingRemediation(finding);
      return {
        id: finding.id, category: finding.category, severity: finding.severity,
        file: relativeLocation(finding.file, aliases), line: finding.line,
        suggestedAction: remediation.steps[0]
      };
    }).filter((finding) => filter === "all" || finding.severity === filter);
    return { workspace: `Workspace ${index + 1}`, findings };
  });
  if (format === "json") return JSON.stringify({ filter, trust, workspaces }, null, 2);
  const lines = ["# Workspace Guard Repository Review", "", `Trust: ${trust}`, `Severity filter: ${filter}`];
  for (const workspace of workspaces) {
    lines.push("", "## " + workspace.workspace, "");
    if (!workspace.findings.length) lines.push("No matching findings.");
    for (const finding of workspace.findings) {
      const location = finding.file + (finding.line ? ":" + finding.line : "");
      lines.push(`- [${finding.severity}] ${finding.id} · ${finding.category} · \`${location}\``, `  Suggested action: ${finding.suggestedAction}`);
    }
  }
  return lines.join("\n");
}
