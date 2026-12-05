---
summary: The projects around eval-kit, whether each is public, and what this repo may say about it.
updated: 2026-12-05
---

# Related projects

Before you describe another project here, in an issue or in a PR, check its row. Ask the owner before you change a row.

eval-kit is private and will be public later. Say nothing in this repo that couldn't go into a public repo once it opens, except in this file's private rows.

| Project      | Visibility | What it is to eval-kit                                                                                                                                                                                                                                                                                       | What's fine to say in public                                              |
| ------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| ontology-kit | Public     | Builds the knowledge bases and the MCP server eval-kit runs agents against. Its cortex is `brain/` (decisions 0030 and 0036 explain the eval side from its end).                                                                                                                                             | Anything; its repo is public: https://github.com/alanbsmith/ontology-kit. |
| canvas-kb    | Private    | Holds the Canvas knowledge bases, their MCP servers and the question sources and replacement seed cases on its main branch. The exact cases of the first real run are at its commit `e8b9e3f`; #3 says how to reproduce it ([0010](decisions/0010-knowledge-bases-and-mcp-servers-stay-out-of-eval-kit.md)). | Its name only.                                                            |
