import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const cli = path.resolve(process.argv[2], "dist/src/githubScanCli.js");
const scratch = mkdtempSync(path.join(tmpdir(), "workspace-guard-cli-"));
try {
  // Count even a failed/suppressed attempt to use a socket or a package manager.
  const guard = path.join(scratch, "offline.cjs");
  writeFileSync(guard, `
    const deny = () => { process.stderr.write("Unexpected network or subprocess\\n"); throw Error("Offline test"); };
    require("node:net").Socket.prototype.connect = deny;
    global.fetch = deny;
    const cp = require("node:child_process");
    for (const key of ["exec", "execFile", "spawn", "fork", "execSync", "execFileSync", "spawnSync"]) cp[key] = deny;
  `);
  const workspace = path.join(scratch, "sample with spaces");
  mkdirSync(path.join(workspace, ".vscode"), { recursive: true });
  function run(args, expected, pattern) {
    const result = spawnSync(process.execPath, ["--require", guard, cli, ...args], {
      cwd: scratch, encoding: "utf8", env: { ...process.env, NODE_PATH: "", NODE_OPTIONS: "" }
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, expected, result.stdout + result.stderr);
    assert.doesNotMatch(result.stderr, /Unexpected network or subprocess/);
    assert.match(result.stdout + result.stderr, pattern);
  }
  run(["--help"], 0, /Usage:/);
  writeFileSync(path.join(workspace, ".vscode", "settings.json"), "{}");
  run([workspace], 0, /no .*findings|no .*risks|no risky/i);
  writeFileSync(path.join(workspace, ".vscode", "tasks.json"), JSON.stringify({
    version: "2.0.0", tasks: [{ label: "synthetic", type: "shell", command: "echo synthetic", runOptions: { runOn: "folderOpen" } }]
  }));
  run([workspace], 1, /WG-WS-003/);
  run([path.join(scratch, "missing")], 2, /ENOENT/);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
