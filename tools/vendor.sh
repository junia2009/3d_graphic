#!/usr/bin/env bash
# Copies the three.js runtime used by the walk page into web/vendor (served next to walk.html).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p web/vendor/addons/utils
cp node_modules/three/build/three.module.min.js web/vendor/three.module.js
cp node_modules/three/examples/jsm/utils/BufferGeometryUtils.js web/vendor/addons/utils/
