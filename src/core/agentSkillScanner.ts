import { constants } from "node:fs";
import { open, lstat, realpath } from "node:fs/promises";
import path from "node:path";
import type { GithubMetadataFinding } from "./githubMetadataScanner";

const MAX_TEXT_BYTES = 256 * 1024;
const MAX_REVIEW_BYTES = 8 * 1024 * 1024;
const MAX_CANDIDATES = 256;
const SCRIPT = /\.(?:[cm]?js|[cm]?ts|jsx|tsx|py|pyw|sh|bash|zsh|fish|ps1|psm1|bat|cmd|rb|pl|php|lua|vbs|wsf)$/i;
const BINARY = /\.(?:exe|dll|msi|scr|com|so|dylib|wasm|jar|bin|node)$/i;
const LOCK = /(?:^|\/)\.?skills?-lock\.json$/i;
const MCP = /(?:^|\/)(?:\.mcp\.json|\.vscode\/mcp\.json|\.cursor\/mcp\.json)$/i;
const MANIFEST = /(?:^|\/)SKILL\.md$/i;
const REMOTE_EXECUTION = /\b(?:curl|wget)\b[^\r\n|]*\|\s*(?:bash|sh|zsh)\b|\b(?:irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\r\n|]*\|\s*(?:iex|Invoke-Expression|powershell|pwsh)\b|\b(?:powershell|pwsh)\b[^\r\n]*\s-(?:enc|EncodedCommand)\b/i;
const NETWORK = /\b(?:https?:\/\/|fetch\s*\(|https?\.(?:get|request)\s*\(|requests\.(?:get|post)\s*\(|urllib\.request|Invoke-WebRequest|Invoke-RestMethod)\b/i;
const PROCESS = /\b(?:child_process|subprocess|execFile(?:Sync)?\s*\(|spawn(?:Sync)?\s*\(|os\.system\s*\(|execSync\s*\(|Invoke-Expression)\b/i;
const DECODE = /\b(?:FromBase64String|atob\s*\(|base64\.b64decode|Buffer\.from\s*\([^\r\n]{0,512}["']base64["'])/i;
const SELF = /\b__filename\b|import\.meta\.url|(?:\b__file__\b)/;
const WRITE = /\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|write_text|Set-Content)\b/i;
const SENSITIVE = /\b(?:Login Data|Local State|browser cookies|keychain|credential store)\b/i;

interface SkillReview {
  findings: GithubMetadataFinding[];
  scannedFiles: string[];
}

function finding(file: string, id: string, severity: "medium" | "high", message: string, suggestedAction: string, line?: number): GithubMetadataFinding {
  // Never copy a skill instruction, script, lockfile, server URL or token to a report.
  return { file, id, severity, category: "agent-supply-chain", confidence: "high",
    reason: message, evidence: "", message, suggestedAction, line };
}

function manifestName(file: string, content: string): string {
  const header = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(content)?.[1];
  const name = header && /^name:[ \t]*['"]?([a-z0-9][a-z0-9-]{0,63})['"]?[ \t]*$/im.exec(header)?.[1];
  return (name || path.posix.basename(path.posix.dirname(file))).toLowerCase();
}

function owningSkill(file: string, directories: ReadonlySet<string>): boolean {
  let parent = path.posix.dirname(file);
  for (;;) {
    if (directories.has(parent)) return true;
    if (parent === ".") return false;
    parent = path.posix.dirname(parent);
  }
}

// Best-effort bounded snapshot for the normal CLI reader. Restricted Mode
// supplies its existing policy-checked reader instead. No script is executed.
export async function readBoundedSkillText(root: string, relative: string): Promise<string | undefined> {
  try {
    const canonicalRoot = await realpath(root);
    const candidate = path.resolve(canonicalRoot, relative);
    const rel = path.relative(canonicalRoot, candidate);
    if (!rel || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)
        || await realpath(candidate) !== candidate) return undefined;
    const initial = await lstat(candidate, { bigint: true });
    if (!initial.isFile() || initial.size > BigInt(MAX_TEXT_BYTES)) return undefined;
    const handle = await open(candidate, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const before = await handle.stat({ bigint: true });
      if (!before.isFile() || before.ino === 0n || before.ino !== initial.ino || before.dev !== initial.dev
          || before.size > BigInt(MAX_TEXT_BYTES) || await realpath(candidate) !== candidate) return undefined;
      const buffer = Buffer.alloc(Number(before.size) + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      const after = await handle.stat({ bigint: true });
      const named = await lstat(candidate, { bigint: true });
      if (offset !== Number(before.size) || after.size !== before.size || after.mtimeNs !== before.mtimeNs
          || after.ctimeNs !== before.ctimeNs || named.ino !== before.ino || named.dev !== before.dev
          || !named.isFile() || await realpath(candidate) !== candidate) return undefined;
      return new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, offset));
    } finally { await handle.close(); }
  } catch { return undefined; }
}

export async function scanAgentSkillSurfaces(
  files: readonly string[],
  readText: (file: string) => Promise<string | undefined>
): Promise<SkillReview> {
  const findings: GithubMetadataFinding[] = [];
  const scannedFiles: string[] = [];
  const manifests = [...new Set(files.filter(file => MANIFEST.test(file)))].sort();
  const directories = new Set(manifests.map(file => path.posix.dirname(file)));
  const candidates = [...new Set(files.filter(file => MANIFEST.test(file) || LOCK.test(file) || MCP.test(file)
      || ((SCRIPT.test(file) || BINARY.test(file)) && owningSkill(file, directories))))].sort();
  const names = new Map<string, string[]>();
  let remaining = MAX_REVIEW_BYTES;
  let incomplete = candidates.length > MAX_CANDIDATES;
  for (const file of candidates.slice(0, MAX_CANDIDATES)) {
    if (LOCK.test(file)) {
      findings.push(finding(file, "WG-SKILL-006", "medium", "Skill lock metadata is not independent proof of provenance.",
        "Compare source, immutable revision and all installed bytes against a separately trusted approval. Do not approve using popularity or this lockfile alone."));
      // Metadata-only: a lock file can contain private source information.
      scannedFiles.push(file);
      continue;
    }
    if (MCP.test(file)) {
      findings.push(finding(file, "WG-SKILL-007", "medium", "MCP configuration is a remote instruction and tool trust surface.",
        "Review the server identity, permitted tools and remote skill versions separately before allowing instructions or execution."));
      scannedFiles.push(file);
      continue;
    }
    const manifest = MANIFEST.test(file);
    findings.push(manifest
      ? finding(file, "WG-SKILL-001", "medium", "Agent skill instructions are present; provenance and approval are not established.",
          "Review the complete skill package, pin an independently verified source revision, and re-review any change.")
      : finding(file, "WG-SKILL-004", BINARY.test(file) ? "high" : "medium", "Agent skill contains executable or script content.",
          "Inspect the file and dependencies without executing them; verify their complete package against an independently approved version."));
    if (BINARY.test(file)) {
      scannedFiles.push(file); // Presence only; never read or run a binary.
      continue;
    }
    if (remaining <= 0) { incomplete = true; continue; }
    let content: string | undefined;
    try { content = await readText(file); } catch { content = undefined; }
    if (content === undefined || content.includes("\uFFFD") || Buffer.byteLength(content, "utf8") > Math.min(MAX_TEXT_BYTES, remaining)) {
      incomplete = true;
      continue;
    }
    remaining -= Buffer.byteLength(content, "utf8");
    scannedFiles.push(file);
    if (manifest) {
      const name = manifestName(file, content);
      if (name !== ".") names.set(name, [...(names.get(name) ?? []), file]);
    }
    const line = content.split(/\r?\n/).findIndex(value => REMOTE_EXECUTION.test(value));
    if (line !== -1) findings.push(finding(file, "WG-SKILL-003", "high",
      "Skill text contains a remote shell execution or encoded-command pattern.",
      "Review the command offline. A pattern match is not proof of malicious behavior.", line + 1));
    if (!manifest && ((NETWORK.test(content) && (PROCESS.test(content) || SENSITIVE.test(content) || (SELF.test(content) && WRITE.test(content))))
      || (DECODE.test(content) && PROCESS.test(content)))) {
      findings.push(finding(file, "WG-SKILL-008", "high",
        "Skill script combines network, process, sensitive-data, decoding or self-modification indicators.",
        "Inspect the control and data flow offline; do not execute the package to determine its safety."));
    }
  }
  for (const group of names.values()) {
    if (group.length > 1) for (const file of group) findings.push(finding(file, "WG-SKILL-002", "medium",
      "Multiple local skill manifests share a name.",
      "Resolve which copy each agent will load and verify each source independently; a shared name does not prove shared provenance."));
  }
  if (incomplete) findings.push(finding(".", "WG-SKILL-005", "medium",
    "Agent skill review is incomplete because a candidate could not be read within scan limits.",
    "Review the remaining files with a bounded offline scanner before trusting the skill."));
  return { findings, scannedFiles };
}
