import { constants, type BigIntStats } from "node:fs";
import { lstat, open, opendir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { resolveHomeguardSettings } from "../core/config";
import { scanGithubMetadata, type GithubMetadataFinding, type GithubMetadataScanResult, type GithubMetadataScannerFs } from "../core/githubMetadataScanner";
import { expandPathInput } from "../core/pathPolicy";

export function incompleteReview(rootPath: string): GithubMetadataScanResult {
  const finding: GithubMetadataFinding = {
    id: "WG-SCAN-001", category: "scan-coverage", severity: "medium", confidence: "high",
    file: ".", reason: "Restricted Mode scan coverage is incomplete.", evidence: "",
    message: "Some content could not be reviewed within the local scan limits.",
    suggestedAction: "Review a smaller local repository folder before granting trust."
  };
  return { rootPath, scannedFiles: [], findings: [finding] };
}

function contains(base: string, candidate: string): boolean {
  return base === candidate || candidate.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
}

function policyPath(candidate: string): string {
  // Reject case aliases conservatively on platforms with case-insensitive volumes.
  return process.platform === "linux" ? candidate : candidate.toLowerCase();
}

function sameObject(left: BigIntStats, right: BigIntStats): boolean {
  return left.ino !== 0n && left.dev === right.dev && left.ino === right.ino;
}

// Compare the already-open object with the validated name before using it.
// This also rejects final symlinks on platforms lacking O_NOFOLLOW.
export async function matchesOpenedEntry(candidate: string, opened: BigIntStats, validate: (name: string) => Promise<void>): Promise<boolean> {
  await validate(candidate);
  const named = await lstat(candidate, { bigint: true });
  await validate(candidate);
  return !named.isSymbolicLink() && sameObject(opened, named);
}

export async function scanRestrictedFolder(rootPath: string, userHighRiskFolders: readonly string[] = []): Promise<GithubMetadataScanResult> {
  const incomplete = incompleteReview(rootPath);
  try {
    const home = homedir();
    const excluded = [...resolveHomeguardSettings({}).highRiskFolders, ...userHighRiskFolders]
      .filter((name) => typeof name === "string" && name.trim())
      .map((name) => policyPath(path.resolve(home, expandPathInput(name, { homeDir: home }))));
    const excludedName = (candidate: string) => excluded.some((base) => contains(base, policyPath(candidate)));
    const broadRoot = (candidate: string) => candidate === path.parse(candidate).root || contains(policyPath(candidate), policyPath(home));
    const selected = path.resolve(rootPath);
    if (excludedName(selected) || broadRoot(selected)) return incomplete;
    const selectedIdentity = await lstat(selected, { bigint: true });
    if (!selectedIdentity.isDirectory()) return incomplete;
    const root = path.normalize(await realpath(selected));
    const forbidden = (candidate: string) => excludedName(candidate) ||
      excludedName(path.resolve(selected, path.relative(root, candidate)));
    if (/^[\\/]{2}/.test(root) || forbidden(root) || broadRoot(root) || !sameObject(selectedIdentity, await stat(root, { bigint: true }))) return incomplete;

    // Canonical names below the root must match byte-for-byte, even on a
    // Windows volume with case-sensitive directories. A rebind fails closed.
    async function validate(candidate: string): Promise<void> {
      if (!contains(root, candidate) || forbidden(candidate) || (await realpath(candidate)) !== candidate
          || !sameObject(selectedIdentity, await lstat(root, { bigint: true }))) {
        throw new Error("Restricted review entry changed");
      }
    }

    let entryCount = 0;
    let directoryCount = 0;
    let remainingBytes = 8 * 1024 * 1024;
    let truncated = false;
    const fileSystem: GithubMetadataScannerFs = {
      async readdir(directory) {
        const entries = [];
        try {
          if (++directoryCount > 256) throw new Error("Directory limit");
          await validate(directory);
          const initial = await lstat(directory, { bigint: true });
          if (!initial.isDirectory()) throw new Error("Directory changed");
          // Linux exposes pinned directory descriptors via procfs. Other
          // platforms revalidate immediately before/after iterating and discard
          // the full listing on any mismatch, then validate each child again.
          const handle = process.platform === "linux" ? await open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW) : undefined;
          try {
            if (handle && (!sameObject(initial, await handle.stat({ bigint: true }))
                || await realpath("/proc/self/fd/" + handle.fd) !== directory)) throw new Error("Directory changed");
            const dir = await opendir(handle ? "/proc/self/fd/" + handle.fd : directory);
            try {
              if (!await matchesOpenedEntry(directory, initial, validate)) throw new Error("Directory changed");
              for (;;) {
                const entry = await dir.read();
                if (!entry) break;
                if (++entryCount > 16_000) { truncated = true; break; }
                if (entry.isSymbolicLink() || forbidden(path.join(directory, entry.name))) { truncated = true; continue; }
                entries.push(entry);
              }
              if (!await matchesOpenedEntry(directory, initial, validate)) throw new Error("Directory changed");
            } finally { await dir.close(); }
          } finally { await handle?.close(); }
          return entries;
        } catch { truncated = true; return []; }
      },
      async readFile(file) {
        try {
          await validate(file);
          const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
          try {
            const info = await handle.stat({ bigint: true });
            const maxBytes = Math.min(256 * 1024, remainingBytes);
            if (!info.isFile() || info.size > BigInt(maxBytes) || !await matchesOpenedEntry(file, info, validate)
                || (process.platform === "linux" && await realpath("/proc/self/fd/" + handle.fd) !== file)) {
              throw new Error("Restricted review file unavailable");
            }
            const size = Number(info.size);
            const data = Buffer.alloc(size + 1);
            const { bytesRead } = await handle.read(data);
            if (bytesRead !== size || !await matchesOpenedEntry(file, info, validate)) {
              throw new Error("Restricted review file unavailable");
            }
            remainingBytes -= bytesRead;
            return data.subarray(0, bytesRead).toString("utf8");
          } finally { await handle.close(); }
        } catch {
          truncated = true;
          return undefined;
        }
      }
    };
    const report = await scanGithubMetadata(root, { fs: fileSystem, resolveExternalWorkflows: false });
    if (truncated) report.findings.push(...incomplete.findings);
    return report;
  } catch {
    return incomplete;
  }
}
