#!/bin/bash
set -e

VERSION=$(grep '"version"' manifest.json | head -1 | sed 's/.*"version": "\(.*\)".*/\1/')
ZIP_NAME="commerce-storefront-debugger-v${VERSION}.zip"

echo "Packaging version ${VERSION}..."

rm -f "${ZIP_NAME}"

zip -r "${ZIP_NAME}" \
  manifest.json \
  schema.json \
  injected.js \
  content.js \
  background.js \
  devtools.html \
  devtools.js \
  panel.html \
  panel.css \
  panel.js \
  validator.js \
  icons/

echo "Created: ${ZIP_NAME}"
echo ""
echo "Next steps:"
echo "  1. Create a new GitHub release tagged v${VERSION}"
echo "  2. Attach ${ZIP_NAME} as a release asset"
echo "  3. Update the Confluence documentation page with the new version"
