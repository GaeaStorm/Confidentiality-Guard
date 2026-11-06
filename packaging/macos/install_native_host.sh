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
HOST_PATH="$PROJECT_DIR/training/run_native_model_host.sh"
TEMPLATE="$SCRIPT_DIR/native-host-manifest.json.template"

if [ ! -x "$PROJECT_DIR/training/.venv/bin/python" ]; then
  echo "The bundled MLX runtime is missing: $PROJECT_DIR/training/.venv" >&2
  exit 1
fi
chmod +x "$HOST_PATH"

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
