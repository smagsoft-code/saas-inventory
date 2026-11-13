# Agents

Specialized Claude Code subagents for this project.

Defined (read-only reviewers, invoked only by the `inventory-change-review` skill): `architecture-reviewer`, `code-reviewer`, `documentation-auditor`, `qa-evidence-reviewer`, `security-auditor`.

Each agent will be scoped to a review or implementation responsibility and must follow the rules in [CLAUDE.md](../../CLAUDE.md).
