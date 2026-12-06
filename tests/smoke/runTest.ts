import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { downloadAndUnzipVSCode, runTests } from "@vscode/test-electron";

async function main(): Promise<void> {
  const extensionDevelopmentPath = path.resolve(__dirname, "../../..");
  const extensionTestsPath = path.resolve(__dirname, "suite/index");
  const fixture = path.join(extensionDevelopmentPath, "tests/fixtures/smoke-risky-workspace");
  const vscodeExecutablePath = await downloadAndUnzipVSCode();
  await runTests({ extensionDevelopmentPath, extensionTestsPath, vscodeExecutablePath, launchArgs: [fixture, "--disable-extensions"] });

  // runTests always passes --disable-workspace-trust. Exercise the same real
  // binary directly, with an empty profile and trust enabled for each fixture.
  for (const kind of ["clean", "flagged"]) {
    const temp = await mkdtemp(path.join(tmpdir(), "workspace-guard-smoke-"));
    try {
      const workspace = path.join(temp, "sample");
      const profile = path.join(temp, "profile");
      await mkdir(path.join(profile, "User"), { recursive: true });
      await writeFile(path.join(profile, "User", "settings.json"), JSON.stringify({
        "security.workspace.trust.enabled": true,
        "security.workspace.trust.startupPrompt": "never",
        "telemetry.telemetryLevel": "off"
      }));
      await mkdir(path.join(workspace, ".vscode"), { recursive: true });
      await writeFile(path.join(workspace, ".vscode", "settings.json"), "{}");
      if (kind === "flagged") await cp(path.join(fixture, ".github"), path.join(workspace, ".github"), { recursive: true });
      const result = await new Promise<number | null>((resolve, reject) => {
        const child = spawn(vscodeExecutablePath, [
          workspace, "--disable-extensions", "--no-sandbox", "--disable-gpu-sandbox", "--disable-updates",
          "--skip-welcome", "--skip-release-notes", "--user-data-dir=" + profile, "--extensions-dir=" + path.join(temp, "extensions"),
          "--extensionDevelopmentPath=" + extensionDevelopmentPath, "--extensionTestsPath=" + extensionTestsPath
        ], { stdio: "inherit", env: { ...process.env, WG_RESTRICTED_FIXTURE: kind } });
        const timer = setTimeout(() => { child.kill(); reject(new Error("Restricted Mode smoke timed out")); }, 150_000);
        child.on("error", (error) => { clearTimeout(timer); reject(error); });
        child.on("exit", (code) => { clearTimeout(timer); resolve(code); });
      });
      if (result !== 0) throw new Error(`Restricted Mode ${kind} fixture exited with ${result}`);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
}

void main().catch((error: unknown) => {
  console.error("Failed to run Workspace Guard smoke tests.", error);
  process.exitCode = 1;
});
