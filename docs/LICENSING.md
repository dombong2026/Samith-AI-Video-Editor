# License and distribution gates

Original Samith source code uses the Apache License, Version 2.0. Copyright 2026 Ton Samith. See LICENSE and THIRD_PARTY_NOTICES.md.

Before releasing binaries:
- Audit the exact npm and Cargo lockfile dependency tree for permissive, copyleft, notification and source-availability obligations.
- Verify external tool/model licenses and source provenance. No third-party executable, model or media is bundled in v0.0.1. FFmpeg licensing is configuration-dependent (https://ffmpeg.org/legal.html). A GPL-enabled FFmpeg build with libx264 is expected for this MVP and must be handled appropriately if redistributed, separately from the Samith originals' license.
- Verify codec patent obligations and redistribution rights in target jurisdictions. This is not legal advice.
- Preserve all required licenses and notices for any future bundled dependencies and fonts.
- Review licenses before integrating code from other editor projects. Reference existing editor concepts without copying their proprietary UI assets or incompatible GPL code.

The CI artifacts are review-only, unsigned development builds; no automatically published release or installer distribution is enabled.
