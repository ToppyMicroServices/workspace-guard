import { constants } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { resolveHomeguardSettings } from "../core/config";
import { scanGithubMetadata, type GithubMetadataFinding, type GithubMetadataScanResult, type GithubMetadataScannerFs } from "../core/githubMetadataScanner";
import { isSameOrDescendantPath, toComparablePath } from "../core/pathPolicy";

export function incompleteReview(rootPath: string): GithubMetadataScanResult {
  const finding: GithubMetadataFinding = {
    id: "WG-SCAN-001", category: "scan-coverage", severity: "medium", confidence: "high",
    file: ".", reason: "Restricted Mode scan coverage is incomplete.", evidence: "",
    message: "Some content could not be reviewed within the local scan limits.",
    suggestedAction: "Review a smaller local repository folder before granting trust."
  };
  return { rootPath, scannedFiles: [], findings: [finding] };
}

export async function scanRestrictedFolder(rootPath: string): Promise<GithubMetadataScanResult> {
  const incomplete = incompleteReview(rootPath);
  try {
    const platform = process.platform;
    const home = toComparablePath(homedir(), platform);
    if ((await lstat(rootPath)).isSymbolicLink()) return incomplete;
    const root = toComparablePath(await realpath(rootPath), platform);
    const sensitive = resolveHomeguardSettings({}).highRiskFolders.map((name) =>
      toComparablePath(path.join(homedir(), name.replace(/^~[\\/]/, "")), platform));
    if (root === path.parse(root).root
      || isSameOrDescendantPath(home, root, platform)
      || sensitive.some((base) => isSameOrDescendantPath(root, base, platform) || isSameOrDescendantPath(base, root, platform))) {
      return incomplete;
    }
    let entryCount = 0;
    let directoryCount = 0;
    let remainingBytes = 8 * 1024 * 1024;
    let truncated = false;
    async function insideRoot(candidate: string): Promise<boolean> {
      const canonical = toComparablePath(await realpath(candidate), platform);
      return isSameOrDescendantPath(canonical, root, platform);
    }
    const fileSystem: GithubMetadataScannerFs = {
      async readdir(directory) {
        const entries = [];
        try {
          if (++directoryCount > 256 || !await insideRoot(directory)) {
            truncated = true;
            return [];
          }
          for await (const entry of await opendir(directory)) {
            if (++entryCount > 16_000) {
              truncated = true;
              break;
            }
            if (entry.isSymbolicLink()) truncated = true;
            entries.push(entry);
          }
        } catch { truncated = true; }
        return entries;
      },
      async readFile(file) {
        if (!await insideRoot(file)) throw new Error("Outside restricted review root");
        const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        try {
          const stat = await handle.stat();
          const maxBytes = Math.min(256 * 1024, remainingBytes);
          if (!stat.isFile() || stat.size > maxBytes) {
            truncated = true;
            return "";
          }
          // A file may grow between stat and read. Read at most the budget.
          const data = Buffer.alloc(Math.min(stat.size + 1, maxBytes + 1));
          const { bytesRead } = await handle.read(data);
          if (bytesRead !== stat.size) {
            truncated = true;
            return "";
          }
          remainingBytes -= bytesRead;
          return data.subarray(0, bytesRead).toString("utf8");
        } finally { await handle.close(); }
      }
    };
    const report = await scanGithubMetadata(root, { fs: fileSystem, resolveExternalWorkflows: false });
    if (truncated) report.findings.push(...incomplete.findings);
    return report;
  } catch {
    return incomplete;
  }
}
