# Workspace Guard

Review an unfamiliar repository before you decide whether to trust it in VS Code. Workspace Guard shows which file and line need attention, why it was flagged, and what to check next. In a trusted window it can also redirect an accidental home-folder open to an escape folder.

## Check your version

In Extensions, search for `@id:ToppyMicroServices.workspace-guard`. Open the listing to check the installed version and publisher. Workspace Guard requires VS Code 1.110 or later. [Official Marketplace listing](https://marketplace.visualstudio.com/items?itemName=ToppyMicroServices.workspace-guard)

The Marketplace **0.1.19** package and the GitHub **daily-v0.2.94** prerelease predate the Restricted Mode review and shareable report preview. Both omit the bundled YAML parser, which can cause the extension or CLI to report `Cannot find module 'yaml'`. If you have either build, keep unfamiliar folders in Restricted Mode. The steps below apply to packages that include the [packaging fix](https://github.com/ToppyMicroServices/workspace-guard/pull/66) and the [Restricted Mode update](https://github.com/ToppyMicroServices/workspace-guard/pull/67). [Official releases and VSIX downloads](https://github.com/ToppyMicroServices/workspace-guard/releases)

## Review your first folder

1. Install Workspace Guard from the official listing or a tagged release. Open the repository folder in VS Code and choose **No, I don't trust the authors** if VS Code asks.
2. In Explorer, expand **Workspace Guard Review**. To refresh it, run **Workspace Guard: Review Repository Trust Surfaces** from the Command Palette. Select a finding to see its relative filename, line when available, reason and suggested action in the Workspace Guard output panel.
3. Inspect the flagged file as text. For example, a task configured to run when a folder opens is worth checking before granting trust. **WG-SCAN-001** means some content was skipped or could not be read. Open a smaller local folder and review anything outside it separately. The trust decision stays with you.

In Restricted Mode the extension reads local repository files, including workflow definitions, VS Code settings and tasks. It skips remote roots and configured high-risk folders and reports incomplete coverage when a symlink or a scan limit prevents a full review. The review operates offline and leaves workspace files and settings untouched.

Agent Skills and local MCP configuration are also review surfaces. The scanner flags unverified skill manifests, same-name copies, bundled scripts and binaries, and selected suspicious script patterns without executing them. A clean report is not provenance verification or a guarantee of safety; see [Agent skill supply-chain review](docs/agent-skill-review.md).

## Work in a trusted folder

- **Prevent an accidental home-folder open.** The default **Redirect** mode opens an escape folder. Use the **WG:** status bar item or **Workspace Guard: Set Protection Mode** to choose Warn, Redirect, Block or Audit Only.
- **Review privacy settings.** Run **Workspace Guard: Audit Telemetry Settings** to see proposed changes. **Apply Privacy Hardening** applies the proposed changes to your user settings. With the default backup setting, **Roll Back Privacy Hardening** can restore their previous values.
- **Share a finding.** In **Workspace Guard Review**, export JSON or Markdown and choose **Shareable report**. It keeps the rule, severity, aliased relative location and recommended action, and omits workspace names, raw evidence and setting values. Review the read-only preview and choose **Save report** or **Cancel**. **Detailed local report** includes identifying paths and finding text. A severity filter controls which findings you see. The overall risk summary includes findings at every severity.

## Run the bundled CLI

To inspect a repository before opening VS Code, use Node.js 22 or later and the `workspace-guard.vsix` asset from a compatible tagged release. Compare its published SHA-256 digest with `shasum -a 256 workspace-guard.vsix` on macOS or Linux, or `Get-FileHash workspace-guard.vsix` in PowerShell. The scanner and YAML parser ship together in the VSIX. [Official releases](https://github.com/ToppyMicroServices/workspace-guard/releases)

```sh
unzip workspace-guard.vsix -d workspace-guard-bundle
node workspace-guard-bundle/extension/dist/src/githubScanCli.js --help
node workspace-guard-bundle/extension/dist/src/githubScanCli.js "/path/to/repository"
```

On Windows, rename a copy to `workspace-guard.zip`, run `Expand-Archive workspace-guard.zip workspace-guard-bundle`, then use the same Node commands with your local path. Exit code **0** means there are no medium or high findings, **1** means review is needed, and **2** means an input or scan error. The separate `dist/src/cli.js` wrapper checks a path before launching the VS Code `code` command.

Workspace Guard sends no telemetry. The scanner runs locally by default. Adding `--resolve-external-workflows` explicitly requests referenced reusable workflow files from GitHub.

## Get help

For usage questions or bugs, include the extension version, VS Code version, operating system, trust mode, and a minimal example you can share. Keep private paths, setting values and credentials out of public issues. For a suspected vulnerability, use the private reporting instructions. [Support](https://github.com/ToppyMicroServices/workspace-guard/blob/main/SUPPORT.md) · [Report a bug](https://github.com/ToppyMicroServices/workspace-guard/issues) · [Security policy](https://github.com/ToppyMicroServices/workspace-guard/blob/main/.github/SECURITY.md)

For developers, the interface reference lists the commands, settings and scanner inputs. [External interface](https://github.com/ToppyMicroServices/workspace-guard/blob/main/docs/external-interface.md) · [Contributing](https://github.com/ToppyMicroServices/workspace-guard/blob/main/CONTRIBUTING.md) · [OpenSSF readiness](https://github.com/ToppyMicroServices/workspace-guard/blob/main/docs/openssf-best-practices.md)

[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/ToppyMicroServices/workspace-guard/badge)](https://securityscorecards.dev/viewer/?uri=github.com/ToppyMicroServices/workspace-guard)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/12215/badge)](https://www.bestpractices.dev/projects/12215)

© 2026 ToppyMicroServices OÜ — Registry code 16551297 — Tallinn, Estonia.
