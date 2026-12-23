# Agent skill supply-chain review (P0, first increment)

Workspace Guard reviews local Agent Skills and MCP trust surfaces before workspace trust. It does not install, execute, fetch or certify skills. Popularity, an audit badge, a skill name and a workspace-provided lockfile are not independent approval.

## Requirements and acceptance

- Discover local SKILL.md files, same-name candidates, script/binary files within the skill directory, recognized lockfiles and MCP configurations through the existing repository review.
- Flag remote execution and combined script capability indicators; findings describe review needs, not a malware verdict.
- Use the existing Restricted Mode reader when present; normal skill text reads have size limits. Do not read binary payloads or lockfile contents. Never echo raw skill content or credentials.
- Report incomplete candidate inspection; existing traversal exclusions apply. No remote fetch, code execution, automatic trust or destructive remediation.
- Test suspicious synthetic input, a benign control, duplicate names, unreadable/oversized text and Restricted Mode. Existing test/build CI remains required.

## Scope and follow-up

This increment is a static snapshot review, not a runtime enforcement mechanism. It cannot detect every malicious skill, resolve global skills or remote MCP-delivered content, verify publisher identity, pin exact package bytes, or detect post-approval mutations. Symlinked installations and ignored directories may be outside coverage; a normal CLI scan is not a security sandbox. Treat scripts, binaries and unreviewed dependencies as untrusted. The next increment must define an independently stored approval (publisher identity, immutable revision, complete byte-level package manifest), verify it before execution, handle aliases and changes, model the approval/revocation transition in Quint, and test against benign controls and sanitized campaign indicators. Never store a trusted approval solely in the inspected repository.

Sources: [Agent Skills specification](https://agentskills.io/specification), [JFrog LeaderboardCoup report, 21–22 Dec 2026](https://research.jfrog.com/post/leaderboardcoup-skills-sh-campaign-windows-infostealer/).
