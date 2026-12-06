#!/usr/bin/env node

import { stat } from "node:fs/promises";
import path from "node:path";

import { formatGithubMetadataScanResult, scanGithubMetadata } from "./core/githubMetadataScanner";

async function main(argv: string[]): Promise<number> {
  if (argv.includes("--help")) {
    process.stdout.write("Usage: node githubScanCli.js [--resolve-external-workflows] [workspace-directory]\nExit 0: no high/medium findings; 1: review needed; 2: input or scan error.\n");
    return 0;
  }
  const paths = argv.filter((value) => value !== "--resolve-external-workflows");
  if (paths.length > 1 || paths.some((value) => value.startsWith("-"))) {
    throw new Error("Expected one workspace directory. Use --help for usage.");
  }
  const resolveExternalWorkflows = argv.includes("--resolve-external-workflows");
  const targetPath = path.resolve(paths[0] ?? ".");
  if (!(await stat(targetPath)).isDirectory()) throw new Error("Expected a workspace directory.");
  const result = await scanGithubMetadata(targetPath, {
    resolveExternalWorkflows
  });
  process.stdout.write(`${formatGithubMetadataScanResult(result)}\n`);

  return result.findings.some((finding) => finding.severity !== "info") ? 1 : 0;
}

void main(process.argv.slice(2)).then((exitCode) => {
  process.exitCode = exitCode;
}).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 2;
});
