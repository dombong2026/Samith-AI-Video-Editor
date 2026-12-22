# macOS distribution and verification

## Developer preview

v0.0.1 was originally bundled without explicit Developer ID signing, notarization, or a post-packaging signature/launch check. A successful compile does not prove that Gatekeeper will accept a downloaded app. The packaging repair applies an ad-hoc code signature, retains executable permissions by distributing only a DMG, checks the disk image, verifies the app bundle signature and CPU architecture, and smoke-tests the copied app on the matching CI Mac.

Select the image matching Apple menu > About This Mac (Apple chip = arm64/aarch64; Intel processor = x86_64/x64). Extract the Actions ZIP, mount the DMG, and copy the app to Applications. A CI-local launch test does not establish Gatekeeper acceptance of a downloaded app. Ad-hoc signatures are not Apple notarization; macOS may reject or warn about these developer test builds. Do not disable Gatekeeper or remove quarantine attributes. If macOS reports a damaged app, stop and check the download and signature.

If you need to test without an Apple Developer certificate, build and run the checked-out source locally using the prerequisites and `npm run dev` from README.

## Notarized release

Before distributing a production binary, complete the dependency/license audit described in LICENSING.md. Obtain an Apple Developer Program membership and Developer ID Application certificate. In the GitHub repository's Settings > Secrets and variables > Actions, create repository secrets (never commit credential values):
- APPLE_CERTIFICATE: base64-encoded exported signing certificate/private-key .p12
- APPLE_CERTIFICATE_PASSWORD: password protecting the .p12
- APPLE_SIGNING_IDENTITY: exact Developer ID Application identity
- APPLE_ID: Apple account email
- APPLE_PASSWORD: app-specific password for notarization
- APPLE_TEAM_ID: Apple Developer team identifier

Dispatch "Build release candidates" on main with notarize_macos enabled. The workflow refuses missing credentials, and uses Tauri's signing/notarization integration. It requires stapler validation, a strict code-signature check, Gatekeeper assessment and native launch verification on the mounted installer app. Only release verified outputs; the current preview workflow does not publish binaries automatically.

References: https://v2.tauri.app/distribute/sign/macos/ and https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/.
