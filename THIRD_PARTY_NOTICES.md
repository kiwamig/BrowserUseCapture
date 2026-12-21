# Third-Party Notices & Acknowledgements

`BrowserUseCapture` is released under the **MIT License** (see [LICENSE](./LICENSE)).
This project builds upon and interoperates with the following open-source libraries and external tools. We are deeply grateful to their authors and communities.

---

## 1. Direct Runtime & Development Dependencies (Permissive Licenses)

All direct npm dependencies declared in `package.json` use permissive open-source licenses compatible with MIT:

| Package | License | Repository / Homepage |
| --- | --- | --- |
| **Playwright** (`playwright`) | Apache-2.0 | https://github.com/microsoft/playwright |
| **Model Context Protocol TypeScript SDK** (`@modelcontextprotocol/sdk`) | MIT | https://github.com/modelcontextprotocol/typescript-sdk |
| **Commander.js** (`commander`) | MIT | https://github.com/tj/commander.js |
| **Zod** (`zod`) | MIT | https://github.com/colinhacks/zod |
| **yaml** (`yaml`) | ISC | https://github.com/eemeli/yaml |
| **TypeScript** (`typescript`) | Apache-2.0 | https://github.com/microsoft/TypeScript |
| **tsx** (`tsx`) | MIT | https://github.com/privatenumber/tsx |

---

## 2. External Tools (Not Bundled — Bring Your Own / Optional Integration)

`BrowserUseCapture` does **not** bundle or redistribute the binaries or model weights of the tools below. Instead, it invokes them as external user-installed processes so that you can combine them cleanly under their respective licenses:

### FFmpeg
- **Role**: External CLI process used to transcode recordings to H.264 MP4, composite transparent PNG telop overlays, and mix optional narration audio.
- **License**: LGPL v2.1+ or GPL v2.0+ depending on the FFmpeg build installed on your system.
- **Homepage**: https://ffmpeg.org/
- **Note**: Because FFmpeg builds with `libx264` are typically distributed under the GPL, `BrowserUseCapture` intentionally omits `ffmpeg-static` from its dependencies and invokes the user's separately installed `ffmpeg` executable.

### Irodori-TTS (彩り TTS) — Optional
- **Role**: Optional local Japanese text-to-speech engine for generating synchronized voiceover narration.
- **Code License**: MIT License (Copyright (c) 2026 Aratako)
- **Repository**: https://github.com/Aratako/Irodori-TTS
- **Model Weights**: https://huggingface.co/Aratako/Irodori-TTS-v5-Small (subject to the model card license on Hugging Face)
- **Note**: Installed separately by the user in `.local/Irodori-TTS` (excluded from Git via `.gitignore`) or connected via an external API server.
