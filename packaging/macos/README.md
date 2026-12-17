# Automatic local model helper for macOS

From the Local Lens toolbar menu or Settings, click **Start local model** to load the model. The button reports when the model is ready. **Generalize** also loads the model on demand. Both actions use Chrome Native Messaging and work offline once the helper and model are installed.

For the unpacked class-project build:

1. Open `chrome://extensions` and copy the 32-character ID shown for Local Lens.
2. Run `./packaging/macos/install_native_host.sh <extension-id>` once.
3. Reload the extension.

To keep existing installations compatible, setup still copies the helper and MLX virtual environment to `~/Library/Application Support/Confidentiality Guard`. Chrome or Edge launches the installed copy on request from the extension. Run setup again when updating the helper. This development installer uses the Mac's existing Python installation and cached model. Its uninstall script removes the browser registrations.

A signed release should bundle the MLX runtime and the approximately 2.1 GB model snapshot inside an installed application-support directory, then render the same native-host manifest with the release extension's fixed ID. Native Messaging still starts that bundled helper on demand; no login item or always-running server is required.
