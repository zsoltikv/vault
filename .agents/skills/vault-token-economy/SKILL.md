---
name: vault-token-economy
description: Minimize VAULT development token usage without compromising correctness, security or required verification.
---

# VAULT Token Economy

## Context
- Search with rg first, then read relevant line ranges.
- Reuse known context; avoid redundant file reads.
- Skip node_modules, dist, lockfiles and generated files
  unless directly relevant.
- Read only task-relevant documentation.

## Execution
- Minimize unnecessary tool calls and command output.
- On failure, inspect complete relevant diagnostics.
- Reuse existing architecture, components and utilities.
- No unrelated refactoring or speculative improvements.
- No subagents or new dependencies without approval.
- If a fix fails twice, investigate the root cause
  before editing again.

## Verification
- Run affected tests during implementation.
- Run all required checks before milestone closure.
- Follow AGENTS.md and repository verification rules.
- Never hide, skip or misrepresent failed checks.

## Communication
- Keep progress updates concise.
- Prefer final reports of 5-10 lines.
- Expand only for important findings or blockers.
- Preserve essential decisions in project documentation.

## Non-negotiable
- Never sacrifice correctness, security, accessibility,
  data integrity or required verification to save tokens.
