#!/bin/sh
set -eu

for MANIFEST in \
  "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.confidentiality_guard.model.json" \
  "$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts/com.confidentiality_guard.model.json"
do
  if [ -f "$MANIFEST" ]; then
    rm "$MANIFEST"
  fi
done

echo "Removed the Confidentiality Guard native model registration."
