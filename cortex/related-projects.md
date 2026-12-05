---
summary: The projects around eval-kit, whether each is public, and what this repo may say about it.
updated: 2026-12-05
---

# Related projects

Before you describe another project here, in an issue or in a PR, check its row. Ask the owner before you change a row.

eval-kit is a member of the [knowledge-base connectome](https://github.com/alanbsmith/knowledge-base-connectome/blob/main/cortex/README.md), which holds the contracts and plans that span eval-kit and ontology-kit. Cross-repo questions start there.

eval-kit is private and will be public later. Say nothing in this repo that couldn't go into a public repo once it opens, except in this file's private rows.

| Project                   | Role       | Visibility | What it is to eval-kit                                                                                                                                                                                                                                                                                       | What's fine to say in public                                                              | Cortex                                                                                                                 |
| ------------------------- | ---------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| ontology-kit              | member     | Public     | Builds the knowledge bases and the MCP server eval-kit runs agents against. Its cortex is `brain/` (decisions 0030 and 0036 explain the eval side from its end).                                                                                                                                             | Anything; its repo is public: [ontology-kit](https://github.com/alanbsmith/ontology-kit). | [ontology-kit cortex](https://github.com/alanbsmith/ontology-kit/blob/main/brain/README.md)                            |
| canvas-kb                 | neighbor   | Private    | Holds the Canvas knowledge bases, their MCP servers and the question sources and replacement seed cases on its main branch. The exact cases of the first real run are at its commit `e8b9e3f`; #3 says how to reproduce it ([0010](decisions/0010-knowledge-bases-and-mcp-servers-stay-out-of-eval-kit.md)). | Its name only.                                                                            |                                                                                                                        |
| knowledge-base-connectome | connectome | Private    | The connectome eval-kit and ontology-kit belong to. It holds the contracts and plans that span them.                                                                                                                                                                                                         | Its name, and that it holds the cross-repo plans and contracts.                           | [knowledge-base-connectome cortex](https://github.com/alanbsmith/knowledge-base-connectome/blob/main/cortex/README.md) |
