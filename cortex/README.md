---
summary: Start here. What the cortex holds, where everything else lives, and how to keep it current.
updated: 2026-12-05
---

# The cortex

The cortex holds the **why** behind eval-kit: why it's built this way, why the work is in this order, and what's still undecided. It's for a session that needs to plan or discuss the project, not change code. Read this page, then open only the files you need. Don't grep the repo first.

## Where things live

| You need                                 | Look in                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| What we're building, goals and non-goals | The root [README.md](../README.md), "Why" and "Principles"                                                    |
| What's planned, in progress or done      | The Eval Kit board (project 3) and the milestones, read live (below)                                          |
| How to change the code, commands, layout | The root [README.md](../README.md), "Development"                                                             |
| How to write a commit or a PR            | The root [README.md](../README.md), "Commits"; PRs use `.github/pull_request_template.md`                     |
| How to write an issue                    | The board's README, "Writing issues" (project 3)                                                              |
| What shipped in each release             | Nothing is released yet; see [now.md](now.md)                                                                 |
| Why something is the way it is           | [decisions/](decisions/) in this folder, listed by `npx repo-cortex@0.1 list --decisions`                     |
| Plans and contracts that span projects   | The [connectome's README](https://github.com/alanbsmith/knowledge-base-connectome/blob/main/cortex/README.md) |
| What's undecided or deferred             | [open-questions.md](open-questions.md)                                                                        |
| Where things stand right now             | [now.md](now.md)                                                                                              |
| The project's own jargon                 | [glossary.md](glossary.md)                                                                                    |
| Why a milestone exists and its lessons   | [milestones/](milestones/)                                                                                    |
| Other projects, and what's private       | [related-projects.md](related-projects.md)                                                                    |

Earlier decisions are also recorded in issues labeled [`decision`](https://github.com/alanbsmith/eval-kit/issues?q=label%3Adecision), where the full thread is. The cortex holds them as files too; which is the one home is an [open question](open-questions.md).

## Reading live status

The cortex never copies a status (open, closed, in progress, who's on it), so it can't go stale here. Read statuses where they live.

```bash
gh issue list --repo alanbsmith/eval-kit --state open --limit 50
gh api repos/alanbsmith/eval-kit/milestones --jq '.[] | "\(.number) \(.title): \(.open_issues) open, \(.closed_issues) closed"'
gh pr list --repo alanbsmith/eval-kit --state merged --limit 20
gh project item-list 3 --owner alanbsmith --format json --limit 200
gh issue list --repo alanbsmith/eval-kit --label decision --state all
```

## Files

| File                                       | Holds                                                                                                       |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| [now.md](now.md)                           | The current focus and why it's the focus. Rewritten often, so check its `updated:` date before trusting it. |
| [open-questions.md](open-questions.md)     | Undecided and deferred questions, each with what would reopen it.                                           |
| [decisions/](decisions/)                   | One file per decision: what was chosen, what else was weighed, and why.                                     |
| [glossary.md](glossary.md)                 | The project's jargon.                                                                                       |
| [milestones/](milestones/)                 | One file per active milestone: why it exists, why now, what finishes it, lessons so far.                    |
| [related-projects.md](related-projects.md) | The projects around this one, which are private, and what's fine to say about each in public.               |

To see every decision at once, read each one's summary and status instead of opening the files:

```bash
npx repo-cortex@0.1 list
```

## Keeping it current

- **A decision's text is never edited.** Record a change of mind as a new decision with `supersedes:` (`npx repo-cortex@0.1 decision "<title>" --supersedes <number>`). Only two things on an old decision may change: typo fixes, and its front matter, where it gets `status: superseded` and `superseded-by:` once the new decision is accepted.
- **Every other file is rewritten in place.** Update its `updated:` date. Git history is its record of changes.
- **Undecided goes in open-questions.md.** When a question is settled, write the decision and delete the entry.
- **Never invent a reason.** If nobody knows why something was chosen, the decision says so, or the question goes in open-questions.md.
- **At the end of a session**, update `now.md` if the focus moved, add a line to the milestone's log, and write any decision you made as `status: proposed`. Only the owner sets `accepted`.
- **Keep files short.** Link to the issue, PR or doc that has the detail instead of repeating it.
- **Check it.** `npx repo-cortex@0.1 check` finds broken links, moved paths, missing front matter and a stale `now.md`.

### Front matter

Every file starts with `summary:` (one line, so a session can choose a file without opening it) and `updated:` (YYYY-MM-DD). A decision also has:

- `status:` `proposed`, `accepted`, `superseded` or `rejected`. A session that writes a decision leaves it `proposed`; the owner accepts or rejects it.
- `date:` the day it was decided.
- `decided-by:` `owner` when the owner chose and gave the reason, or `owner, on a recommendation` when the owner accepted another person's recommendation and reason.
- Where they apply: `supersedes:`, `superseded-by:` and `links:`.
