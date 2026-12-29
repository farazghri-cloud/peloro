#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Peloro Offline Bundle Builder
# Run this on ANY machine WITH internet access to produce a single portable
# archive (peloro-offline-<arch>.tar.gz) that installs Peloro on an Ubuntu
# 22.04 / 24.04 / 26.04 server with ZERO internet access.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/farazghri-cloud/peloro/main/offline-pack.sh | bash
#   # Optional ARM64 target:
#   ARCH=arm64 bash offline-pack.sh
# ==============================================================================

REPO_URL="${PELORO_REPO:-https://github.com/farazghri-cloud/peloro.git}"
NODE_VERSION="22.14.0"
TARGET_ARCH="${ARCH:-x64}"
OUT_DIR="$(pwd)"
OUT_FILE="${OUT_DIR}/peloro-offline-${TARGET_ARCH}.tar.gz"

RED='\033[0;31m'
GREEN='\033[0;32m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

log() { echo -e "${CYAN}[Peloro Pack]${NC} $*"; }
ok()  { echo -e "${GREEN}[✓]${NC} $*"; }
err() { echo -e "${RED}[✗]${NC} $*" >&2; }

if [[ "$TARGET_ARCH" != "x64" && "$TARGET_ARCH" != "arm64" ]]; then
  err "Invalid ARCH=${TARGET_ARCH}. Use ARCH=x64 or ARCH=arm64."
  exit 1
fi

for cmd in curl tar; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    err "Required command not found: $cmd"
    exit 1
  fi
done

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

# 1. Download Node.js 22 LTS binary tarball for the target offline Linux server
NODE_TARBALL="node-v${NODE_VERSION}-linux-${TARGET_ARCH}.tar.xz"
log "Downloading Node.js v${NODE_VERSION} (${TARGET_ARCH})..."
curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${NODE_TARBALL}" -o "${WORK_DIR}/${NODE_TARBALL}"
ok "Downloaded ${NODE_TARBALL}"

# Use local node if >= 20, otherwise extract the downloaded Node temporarily (when host arch matches)
BUILD_PATH="$PATH"
if ! command -v npm >/dev/null 2>&1; then
  HOST_ARCH="$(uname -m)"
  if [[ ( "$HOST_ARCH" == "x86_64" && "$TARGET_ARCH" == "x64" ) || ( "$HOST_ARCH" == "aarch64" && "$TARGET_ARCH" == "arm64" ) ]]; then
    mkdir -p "${WORK_DIR}/node-host"
    tar -xJf "${WORK_DIR}/${NODE_TARBALL}" -C "${WORK_DIR}/node-host" --strip-components=1
    BUILD_PATH="${WORK_DIR}/node-host/bin:${PATH}"
  else
    err "Node.js / npm is required on this build machine to compile the bundle."
    exit 1
  fi
fi

# 2. Obtain Peloro source (local repo if run inside it, otherwise clone from GitHub)
SRC_DIR="${WORK_DIR}/src"
if [[ -f "./server/package.json" && -f "./client/package.json" && -f "./install-offline.sh" ]]; then
  log "Using local Peloro source directory..."
  mkdir -p "$SRC_DIR"
  cp -r ./server ./client ./package.json ./.env.example ./install-offline.sh "$SRC_DIR/"
  rm -rf "${SRC_DIR}/server/data" "${SRC_DIR}/server/uploads" "${SRC_DIR}/server/dist" "${SRC_DIR}/client/dist"
else
  if ! command -v git >/dev/null 2>&1; then
    err "git is required to clone Peloro from GitHub."
    exit 1
  fi
  log "Cloning Peloro from ${REPO_URL}..."
  git clone --depth 1 "$REPO_URL" "$SRC_DIR"
fi

# 3. Install dependencies & build production client + server
log "Installing client dependencies and building frontend..."
PATH="$BUILD_PATH" npm --prefix "${SRC_DIR}/client" install --no-audit --no-fund
PATH="$BUILD_PATH" npm --prefix "${SRC_DIR}/client" run build

log "Installing server dependencies and building backend..."
PATH="$BUILD_PATH" npm --prefix "${SRC_DIR}/server" install --no-audit --no-fund
PATH="$BUILD_PATH" npm --prefix "${SRC_DIR}/server" run build

log "Pruning devDependencies from server for lean offline bundle..."
PATH="$BUILD_PATH" npm --prefix "${SRC_DIR}/server" prune --omit=dev

# 4. Assemble clean self-contained bundle directory
BUNDLE_ROOT="${WORK_DIR}/peloro-offline"
mkdir -p "${BUNDLE_ROOT}/app/server" "${BUNDLE_ROOT}/app/client"

cp -r "${SRC_DIR}/server/dist" "${BUNDLE_ROOT}/app/server/"
cp -r "${SRC_DIR}/server/node_modules" "${BUNDLE_ROOT}/app/server/"
cp "${SRC_DIR}/server/package.json" "${BUNDLE_ROOT}/app/server/"
cp -r "${SRC_DIR}/client/dist" "${BUNDLE_ROOT}/app/client/"
cp "${SRC_DIR}/package.json" "${BUNDLE_ROOT}/app/"
cp "${SRC_DIR}/.env.example" "${BUNDLE_ROOT}/app/"
cp "${SRC_DIR}/install-offline.sh" "${BUNDLE_ROOT}/install-offline.sh"
chmod +x "${BUNDLE_ROOT}/install-offline.sh"
cp "${WORK_DIR}/${NODE_TARBALL}" "${BUNDLE_ROOT}/${NODE_TARBALL}"

echo "${NODE_VERSION}" > "${BUNDLE_ROOT}/.node-version"
echo "${TARGET_ARCH}" > "${BUNDLE_ROOT}/.arch"

log "Compressing offline bundle into ${OUT_FILE}..."
tar -czf "$OUT_FILE" -C "$WORK_DIR" peloro-offline

SIZE="$(du -h "$OUT_FILE" | awk '{print $1}')"
echo ""
echo -e "${GREEN}${BOLD}============================================================${NC}"
echo -e "${GREEN}${BOLD}  ✓ Peloro Offline Bundle Created Successfully!             ${NC}"
echo -e "${GREEN}${BOLD}============================================================${NC}"
echo -e "  File: ${BOLD}${OUT_FILE}${NC} (${SIZE})"
echo ""
echo "  Copy this file to your offline Iran/Ubuntu server, then run:"
echo -e "    ${CYAN}tar -xzf $(basename "$OUT_FILE") && cd peloro-offline && sudo ./install-offline.sh${NC}"
echo ""
