import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import https from "node:https";
import type * as vscode from "vscode";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activate } from "../src/vscodeExtension";

const mock = vi.hoisted(() => {
  const dispose = () => {};
  const disposable = { dispose };
  const commands = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  const folderListeners = new Set<() => Promise<unknown>>();
  const preview = new Map<string, { provideTextDocumentContent: (uri: unknown) => string }>();
  const appendLine = vi.fn();
  const write = vi.fn();
  const save = vi.fn();
  const prompt = vi.fn();
  const select = vi.fn();
  const content: string[] = [];
  const inspect = vi.fn();
  const configUpdate = vi.fn();
  const configListener = vi.fn(() => disposable);
  const stateUpdate = vi.fn();
  const folders: { uri: { fsPath: string; scheme: string; authority: string }; name: string }[] = [];
  const api = {
    EventEmitter: class { event = () => {}; fire() {} },
    ExtensionMode: { Test: 3 }, StatusBarAlignment: { Left: 1 },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1 },
    Uri: {
      from: (u: { scheme: string; path: string }) => ({ ...u, toString: () => u.scheme + ":" + u.path }),
      joinPath: (_: unknown, target: string) => ({ fsPath: target })
    },
    extensions: { all: [] },
    commands: { registerCommand: (name: string, callback: (...args: unknown[]) => Promise<unknown>) => {
      commands.set(name, callback); return { dispose: () => commands.delete(name) };
    } },
    window: {
      createOutputChannel: () => ({ appendLine, show: () => {}, dispose }),
      createTreeView: () => disposable,
      createStatusBarItem: () => ({ show: () => {}, dispose }),
      showQuickPick: select, showInformationMessage: prompt, showSaveDialog: save,
      showTextDocument: async (doc: { text: string }) => { content.push(doc.text); }
    },
    workspace: {
      isTrusted: false, workspaceFolders: folders, textDocuments: [],
      getConfiguration: () => ({ inspect, get: (_: string, fallback?: unknown) => fallback, update: configUpdate }),
      onDidGrantWorkspaceTrust: () => disposable,
      onDidChangeWorkspaceFolders: (cb: () => Promise<unknown>) => {
        folderListeners.add(cb); return { dispose: () => folderListeners.delete(cb) };
      },
      onDidChangeConfiguration: configListener, onDidCloseTextDocument: () => disposable,
      registerTextDocumentContentProvider: (scheme: string, provider: { provideTextDocumentContent: (uri: unknown) => string }) => {
        preview.set(scheme, provider); return disposable;
      },
      openTextDocument: async (uri: { scheme: string }) => ({ uri, text: preview.get(uri.scheme)!.provideTextDocumentContent(uri) }),
      fs: { writeFile: write }
    }
  };
  return { api, appendLine, inspect, commands, folderListeners, folders, content, write, save, select, prompt, stateUpdate, configUpdate, configListener };
});
vi.mock("vscode", () => mock.api);
let root: string;
const subscriptions: vscode.Disposable[] = [];
const manifest = require("../package.json");
async function start(trusted: boolean) {
  mock.api.workspace.isTrusted = trusted;
  const state = { get: (_: string, fallback?: unknown) => fallback, update: mock.stateUpdate };
  await activate({
    subscriptions, extension: { packageJSON: manifest }, extensionMode: 3,
    globalState: state, workspaceState: state
  } as unknown as vscode.ExtensionContext);
}
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "workspace-guard-host-"));
  await mkdir(path.join(root, ".vscode"));
  await writeFile(path.join(root, ".vscode", "settings.json"), '{"code-runner.executorMap":{"x":"MOCK_SECRET"}}');
  mock.folders.splice(0, mock.folders.length, { name: "private", uri: { fsPath: root, scheme: "file", authority: "" } });
  mock.content.length = 0;
  vi.clearAllMocks();
  mock.inspect.mockReset();
});
afterEach(async () => {
  subscriptions.splice(0).forEach((item) => item.dispose());
  mock.commands.clear();
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

it("reuses only local review on startup, folder events, and direct calls before trust", async () => {
  const network = vi.spyOn(https, "get").mockImplementation(() => { throw Error("unexpected network"); });
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("unexpected network"));
  await start(false);
  for (const refresh of mock.folderListeners) await refresh();
  await mock.commands.get("homeguard.reviewGithubAutomation")!();
  for (const { command, enablement } of manifest.contributes.commands) {
    if (enablement) expect(() => mock.commands.get(command)!()).toThrow(/requires a trusted workspace/);
  }
  expect(network).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  for (const effect of [mock.write, mock.stateUpdate, mock.configUpdate, mock.configListener, mock.select, mock.save]) {
    expect(effect).not.toHaveBeenCalled();
  }
});

it("shows the relative filename and line through the Restricted Mode details command", async () => {
  await start(false);
  const [report] = await mock.commands.get("homeguard.refreshGithubAutomationReview")!() as { findings: { file: string; line: number }[] }[];
  await mock.commands.get("homeguard.showGithubFindingDetails")!(report.findings[0]);
  const details = mock.appendLine.mock.lastCall![0];
  expect(details).toContain("Location: .vscode/settings.json:1");
  expect(details).not.toContain(root);
  expect(mock.write).not.toHaveBeenCalled();
});

it("uses high-risk folders from the user settings without accepting a workspace override", async () => {
  const excluded = path.join(root, ".vscode");
  mock.inspect.mockImplementation((key: string) => key === "highRiskFolders"
    ? { globalValue: [excluded], workspaceValue: [] } : undefined);
  await start(false);
  const refresh = mock.commands.get("homeguard.refreshGithubAutomationReview")!;
  expect(await refresh()).toMatchObject([{ scannedFiles: [], findings: [{ id: "WG-SCAN-001" }] }]);
  mock.inspect.mockImplementation((key: string) => key === "highRiskFolders"
    ? { globalValue: [], workspaceValue: [excluded] } : undefined);
  expect(await refresh()).toMatchObject([{ scannedFiles: [".vscode/settings.json"], findings: [{ id: "WG-WS-001" }] }]);
});

it("keeps hidden findings in the refresh and detailed Markdown risk summaries", async () => {
  await start(true);
  mock.select.mockResolvedValueOnce({ label: "Info", filter: "info" });
  await mock.commands.get("homeguard.setGithubReviewSeverityFilter")!();
  await mock.commands.get("homeguard.refreshGithubAutomationReview")!();
  expect(mock.prompt.mock.lastCall?.[0]).toMatch(/1 repository review finding/);

  mock.select.mockResolvedValueOnce({ shareable: false });
  mock.prompt.mockResolvedValueOnce("Cancel");
  await mock.commands.get("homeguard.exportGithubReviewMarkdown")!();
  const markdown = mock.content.at(-1)!;
  expect(markdown).toMatch(/Trust: (High Risk|Review Needed)/);
  expect(markdown).toContain("Severity filter: info");
  expect(markdown).toContain("No info findings");
  expect(markdown).not.toContain("WG-WS-001");
});

it.each([["Json", "json"], ["Markdown", "md"]])("previews exact %s contents and saves only on confirmation", async (command) => {
  await start(true);
  const exportReport = mock.commands.get("homeguard.exportGithubReview" + command)!;
  mock.select.mockResolvedValue({ shareable: true });
  mock.prompt.mockResolvedValueOnce("Cancel");
  await exportReport();
  expect(mock.save).not.toHaveBeenCalled();
  expect(mock.write).not.toHaveBeenCalled();
  expect(mock.content[0]).toContain("WG-WS-001");
  expect(mock.content[0]).not.toContain("MOCK_SECRET");
  expect(mock.content[0]).not.toContain(root);
  mock.prompt.mockResolvedValueOnce("Save report");
  mock.save.mockResolvedValueOnce(undefined);
  await exportReport();
  expect(mock.write).not.toHaveBeenCalled();
  mock.prompt.mockResolvedValueOnce("Save report");
  mock.save.mockResolvedValueOnce({ fsPath: "review" });
  await exportReport();
  expect(mock.write).toHaveBeenCalledOnce();
  expect(new TextDecoder().decode(mock.write.mock.calls[0][1])).toEqual(mock.content[2]);
});
