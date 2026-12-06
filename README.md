# Workspace Guard

[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/ToppyMicroServices/workspace-guard/badge)](https://securityscorecards.dev/viewer/?uri=github.com/ToppyMicroServices/workspace-guard)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/12215/badge)](https://www.bestpractices.dev/projects/12215)

Prevent accidental home-directory opens in VS Code and review risky repository trust surfaces before trusting a repository.

Privacy-first and offline-first by default: installing and using the extension does not send telemetry, phone home, or require remote access. Only the optional `--resolve-external-workflows` scan mode fetches external workflow files.

## Quick Start

1. Install Workspace Guard in VS Code.
2. Open unfamiliar local repositories in Restricted Mode. Workspace Guard offers an offline, read-only review there. Redirect, privacy settings, exports and clipboard actions become available after you trust the workspace.
3. Open the `Workspace Guard Review` section in Explorer for a lightweight repository review tree inside VS Code, then click any finding for remediation guidance.
4. In a trusted workspace, choose a severity filter and export JSON or Markdown. “Shareable report” hides workspace names, identifying filenames, raw evidence and setting values. Inspect the read-only preview, then select **Save report**.
5. Run `Workspace Guard: Review Repository Trust Surfaces` from the Command Palette if you want the same review in the output panel.
6. To inspect a repository before opening VS Code, use the bundled scanner below.

## Run the bundled CLI

Use Node.js 22 or later. Download `workspace-guard.vsix` from a tagged [ToppyMicroServices/workspace-guard release](https://github.com/ToppyMicroServices/workspace-guard/releases). Check the repository and tag and compare the asset's published SHA-256 digest with `shasum -a 256 workspace-guard.vsix` (PowerShell: `Get-FileHash workspace-guard.vsix`). Extract the VSIX as a ZIP into a fresh folder. On macOS or Linux:

```sh
unzip workspace-guard.vsix -d workspace-guard-bundle
node workspace-guard-bundle/extension/dist/src/githubScanCli.js --help
node workspace-guard-bundle/extension/dist/src/githubScanCli.js "/path/to/repository"
```

On Windows, rename a copy to `workspace-guard.zip`, run `Expand-Archive workspace-guard.zip workspace-guard-bundle`, then run the same Node commands with a local repository path. The scanner and its YAML parser ship together. These commands do not contact a package registry or install npm packages.

The scanner exits with 0 for no high/medium findings, 1 for findings requiring review and 2 for an input or scan error. To use the separate VS Code launch wrapper, invoke `node workspace-guard-bundle/extension/dist/src/cli.js "/path/to/repository"` with the VS Code `code` command on PATH.

If you want the scanner to inspect external reusable workflows as well, add `--resolve-external-workflows`. That mode is opt-in because it fetches the referenced workflow files.

Project docs: [External interface](https://github.com/ToppyMicroServices/workspace-guard/blob/main/docs/external-interface.md) · [Contributing](https://github.com/ToppyMicroServices/workspace-guard/blob/main/CONTRIBUTING.md) · [Support](https://github.com/ToppyMicroServices/workspace-guard/blob/main/SUPPORT.md) · [Security](https://github.com/ToppyMicroServices/workspace-guard/blob/main/.github/SECURITY.md) · [OpenSSF readiness](https://github.com/ToppyMicroServices/workspace-guard/blob/main/docs/openssf-best-practices.md)

Disclaimer: Workspace Guard reduces common VS Code workspace and repository-trust mistakes, but it is not a sandbox, malware scanner, or guarantee against all unsafe repositories, extensions, or user actions.

© 2026 ToppyMicroServices OÜ — Registry code 16551297 — Tallinn, Estonia.
