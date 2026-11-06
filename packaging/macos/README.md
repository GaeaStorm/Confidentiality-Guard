# Automatic local model helper for macOS

The browser extension uses Chrome Native Messaging to start the MLX model only when Generalize is used. It does not open a localhost port, does not require a desktop launcher, and remains offline after the model and runtime have been installed.

For the unpacked class-project build:

1. Open `chrome://extensions` and copy the 32-character ID shown for Confidentiality Guard.
2. Run `./packaging/macos/install_native_host.sh <extension-id>` once.
3. Reload the extension.

Chrome or Edge will subsequently start `training/run_native_model_host.sh` automatically. The current installer registers the checked-out workspace runtime, which is appropriate for development and classroom distribution on the same Mac.

A signed release should bundle the MLX runtime and the approximately 2.1 GB model snapshot inside an installed application-support directory, then render the same native-host manifest with the release extension's fixed ID. Native Messaging still starts that bundled helper on demand; no login item or always-running server is required.
