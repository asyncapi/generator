---
"@asyncapi/generator": patch
---

Fix `saveContentToFile` in the React renderer to preserve the original parent directory when renaming files, preventing unintended overwrites when the directory contains the source filename.
