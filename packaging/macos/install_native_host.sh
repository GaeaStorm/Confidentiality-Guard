#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
  echo "Usage: $0 <chrome-extension-id>" >&2
  exit 2
fi

EXTENSION_ID=$1
case "$EXTENSION_ID" in
  *[!a-p]*|'') echo "Expected the 32-character Chrome extension ID." >&2; exit 2 ;;
esac
if [ "${#EXTENSION_ID}" -ne 32 ]; then
  echo "Expected the 32-character Chrome extension ID." >&2
  exit 2
fi

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)
SOURCE_DIR="$PROJECT_DIR/training"
INSTALL_ROOT="$HOME/Library/Application Support/Confidentiality Guard"
TEMPLATE="$SCRIPT_DIR/native-host-manifest.json.template"

if [ ! -x "$SOURCE_DIR/.venv/bin/python" ]; then
  echo "The project MLX runtime is missing: $SOURCE_DIR/.venv" >&2
  exit 1
fi

# Chrome's child process can be denied access to scripts under Documents.
umask 077
mkdir -p "$INSTALL_ROOT"
HOST_DIR=$(mktemp -d "$INSTALL_ROOT/host.XXXXXXXX")
HOST_PATH="$HOST_DIR/run_native_model_host.sh"
ditto "$SOURCE_DIR/.venv" "$HOST_DIR/.venv"
install -m 0755 "$SOURCE_DIR/run_native_model_host.sh" "$HOST_PATH"
install -m 0644 "$SOURCE_DIR/native_model_host.py" "$HOST_DIR/native_model_host.py"

ESCAPED_HOST_PATH=$(printf '%s' "$HOST_PATH" | sed 's/[&|]/\\&/g')
TMP_MANIFEST=$(mktemp -t confidentiality-guard-host.XXXXXX)
trap 'rm -f "$TMP_MANIFEST"' EXIT INT TERM
sed -e "s|__HOST_PATH__|$ESCAPED_HOST_PATH|g" -e "s|__EXTENSION_ID__|$EXTENSION_ID|g" "$TEMPLATE" > "$TMP_MANIFEST"

for TARGET_DIR in \
  "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts" \
  "$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts"
do
  mkdir -p "$TARGET_DIR"
  install -m 0644 "$TMP_MANIFEST" "$TARGET_DIR/com.confidentiality_guard.model.json"
done

echo "Installed the on-demand local model helper for extension $EXTENSION_ID."
echo "Reload the extension once; Chrome will start the model automatically when needed."
