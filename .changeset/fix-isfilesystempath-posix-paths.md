---
"@asyncapi/generator": patch
---

`utils.isFileSystemPath()` now recognizes POSIX-style relative template paths (`./` and `../`) regardless of the OS path separator. On Windows, where `path.sep` is `\`, a local template passed as `./path/to/template` was treated as an npm package name, which triggered an unnecessary install instead of resolving the local directory.
