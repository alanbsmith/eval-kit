---
summary: How milestone files work. One file per active milestone; the tracker holds its issues.
updated: 2026-12-05
---

# Milestones

One file per milestone that's active or next. Each holds what the tracker can't: why the milestone exists, why it comes now, what finishes it, and lessons from its sessions. Its issues and their statuses stay in the tracker.

Every file has four sections: **Why**, **Why now**, **Done when**, and **Log**. The log is dated one-line entries, newest last, added at the end of each session. A file with its own layout (an overview of several milestones, say) sets `layout: free` in its front matter. When a milestone closes, add a last log line, move anything still undecided to [open-questions.md](../open-questions.md), and delete the file once nothing links to it.

eval-kit has eight milestones on GitHub, numbered in the order the board's README says to work through them. Work runs in issues, each with **Context** and **Done when**, and the owner merges the PRs. The board's README ("How the board is organized") describes the board.

A new milestone file looks like this:

```markdown
---
summary: <Milestone name>, in progress. Why it exists and what finishes it.
updated: YYYY-MM-DD
links: ["<the tracker's milestone URL>"]
---

# <Milestone name>

## Why

## Why now

## Done when

## Log

- YYYY-MM-DD: milestone created.
```
