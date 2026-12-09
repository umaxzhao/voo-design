# Native editor packaging

## Ad-hoc artifact (no certificates)

```
cargo build --release
codesign --force --sign - --timestamp=none target/release/voo-gpui-editor
ditto -c -k --keepParent voo-gpui-editor voo-gpui-editor-0.1.0-macos-arm64.zip
hdiutil create -volname "VOO Native Editor" -srcfolder voo-gpui-editor \
  -ov -format UDZO voo-gpui-editor-0.1.0-macos-arm64.dmg
```

Ad-hoc signing only satisfies the local designated requirement. Gatekeeper
still blocks the artifact on other machines, so it is a build check, not a
release.

## Signed and notarized release

The owner provides the signing identity and notarization credentials; the
build stops at the verified artifact.

1. Build: `cargo build --release`.
2. Sign with the hardened runtime and a secure timestamp:
   `codesign --force --options runtime --timestamp --sign "Developer ID Application: <name> (<team>)" target/release/voo-gpui-editor`
3. Verify: `codesign --verify --strict --verbose=2` and `spctl -a -vv`.
4. Package the binary with `ditto` or `hdiutil` as above.
5. Notarize: `xcrun notarytool submit <artifact> --keychain-profile <profile> --wait`
   (or `--apple-id`, `--team-id` and `--password` from the environment).
6. Staple: `xcrun stapler staple <artifact>`.
7. Verify: `spctl -a -t open --context context:primary-signature -v <artifact>`.

Credentials are read from the environment (`APPLE_ID`, `APPLE_TEAM_ID`,
`APPLE_APP_PASSWORD`) or a `notarytool` keychain profile. Uploading the
artifact or creating the GitHub release is left to the owner.

## Desktop shell

`npm run tauri build` packages the Tauri shell after
`scripts/build-native-editor.mjs` stages the native binary. Sign and notarize
the resulting `.app`/`.dmg` with the same identity and pipeline.
