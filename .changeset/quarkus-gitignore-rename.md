---
"@asyncapi/generator": patch
---

Kafka and WebSocket client templates: Java (Quarkus). Ship the `.gitignore` files (project root and `.mvn/wrapper/`) as `{.gitignore}`, so npm keeps them in the published tarball and generated projects get them again. The baked-in templates build now fails when a template has a `.gitignore` or `.npmignore` file under `template/`.
