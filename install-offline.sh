#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Peloro Messenger — 100% OFFLINE Installer for Ubuntu 22.04 / 24.04 / 26.04
# Requires ZERO internet access! Installs bundled Node.js 22 LTS, pre-built
# Peloro server & frontend (with local Vazirmatn font), systemd service, and
# optional native HTTPS (existing cert or offline self-signed SSL).
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="/opt/peloro"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

log()  { echo -e "${CYAN}[Peloro Offline]${NC} $*"; }
ok()   { echo -e "${GREEN}[✓]${NC} $*"; }
warn() { echo -e "${YELLOW}[!]${NC} $*"; }
err()  { echo -e "${RED}[✗]${NC} $*" >&2; }

prompt_tty() {
  local message="$1"
  local varname="$2"
  local default_val="${3:-}"
  local input=""
  if [[ -r /dev/tty ]]; then
    read -rp "$message" input </dev/tty || true
  else
    read -rp "$message" input || true
  fi
  if [[ -z "$input" && -n "$default_val" ]]; then
    input="$default_val"
  fi
  printf -v "$varname" '%s' "$input"
}

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  err "Please run as root: sudo ./install-offline.sh"
  exit 1
fi

if [[ ! -d "${SCRIPT_DIR}/app/server/dist" || ! -d "${SCRIPT_DIR}/app/client/dist" ]]; then
  err "Offline bundle files not found next to install-offline.sh."
  err "First build the bundle on an online machine using: ./offline-pack.sh"
  exit 1
fi

echo -e "${BOLD}${CYAN}"
echo "============================================================"
echo "     Peloro Messenger — 100% OFFLINE Ubuntu Installer       "
echo "        Zero Internet Required • Ubuntu 22 / 24 / 26        "
echo "============================================================"
echo -e "${NC}"

# 1. Install bundled Node.js 22 LTS offline (if current node < 22.13)
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  CUR_VER="$(node -v | sed 's/^v//')"
  MAJOR="$(echo "$CUR_VER" | cut -d. -f1)"
  MINOR="$(echo "$CUR_VER" | cut -d. -f2)"
  if [[ "$MAJOR" -gt 22 ]] || [[ "$MAJOR" -eq 22 && "$MINOR" -ge 13 ]]; then
    ok "Node.js v${CUR_VER} already installed."
    NEED_NODE=0
  fi
fi

if [[ "$NEED_NODE" -eq 1 ]]; then
  NODE_TAR="$(ls "${SCRIPT_DIR}"/node-v*-linux-*.tar.xz 2>/dev/null | head -n1 || true)"
  if [[ -z "$NODE_TAR" ]]; then
    err "Bundled Node.js tarball not found in ${SCRIPT_DIR}."
    exit 1
  fi
  log "Installing bundled Node.js from $(basename "$NODE_TAR")..."
  tar -xJf "$NODE_TAR" -C /usr/local --strip-components=1
  hash -r
  ok "Node.js $(node -v) installed offline."
fi

# 2. Deploy pre-built Peloro files into /opt/peloro (preserving existing DB & uploads!)
log "Deploying Peloro to ${INSTALL_DIR}..."
mkdir -p "${INSTALL_DIR}/server/data" "${INSTALL_DIR}/server/uploads" "${INSTALL_DIR}/certs"
rm -rf "${INSTALL_DIR}/server/dist" "${INSTALL_DIR}/server/node_modules" "${INSTALL_DIR}/client/dist"
mkdir -p "${INSTALL_DIR}/client"

cp -r "${SCRIPT_DIR}/app/server/dist" "${INSTALL_DIR}/server/"
cp -r "${SCRIPT_DIR}/app/server/node_modules" "${INSTALL_DIR}/server/"
cp "${SCRIPT_DIR}/app/server/package.json" "${INSTALL_DIR}/server/"
cp -r "${SCRIPT_DIR}/app/client/dist" "${INSTALL_DIR}/client/"
cp "${SCRIPT_DIR}/app/package.json" "${INSTALL_DIR}/"
cp "${SCRIPT_DIR}/app/.env.example" "${INSTALL_DIR}/"
ok "Application files deployed (existing data & uploads preserved)."

# 3. Interactive Offline SSL / Port / Intranet Configuration
echo ""
echo -e "${BOLD}HTTPS / SSL Configuration (Offline):${NC}"
echo "  1) Use existing SSL certificate files (fullchain.pem & privkey.pem)"
echo "  2) Generate offline Self-Signed SSL certificate (enables HTTPS/mic/camera with zero internet)"
echo "  3) HTTP only (no SSL)"
echo ""

SSL_CHOICE="2"
prompt_tty "Select SSL mode [1/2/3, default: 2]: " SSL_CHOICE "2"

LOCAL_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || echo '127.0.0.1')"
DOMAIN_NAME=""
SSL_CERT_PATH=""
SSL_KEY_PATH=""
APP_PORT="443"
PROTO="https"

case "$SSL_CHOICE" in
  1)
    prompt_tty "Enter domain or IP (e.g. chat.yourdomain.ir): " DOMAIN_NAME "$LOCAL_IP"
    prompt_tty "Path to SSL certificate (fullchain.pem): " SSL_CERT_PATH ""
    prompt_tty "Path to SSL private key (privkey.pem): " SSL_KEY_PATH ""
    if [[ ! -f "$SSL_CERT_PATH" || ! -f "$SSL_KEY_PATH" ]]; then
      err "Certificate or key file not found!"
      exit 1
    fi
    prompt_tty "HTTPS port [default: 443]: " APP_PORT "443"
    PROTO="https"
    ;;
  2)
    prompt_tty "Enter domain or server IP for the certificate [default: ${LOCAL_IP}]: " DOMAIN_NAME "$LOCAL_IP"
    prompt_tty "HTTPS port [default: 443]: " APP_PORT "443"
    SSL_CERT_PATH="${INSTALL_DIR}/certs/peloro.crt"
    SSL_KEY_PATH="${INSTALL_DIR}/certs/peloro.key"
    if ! command -v openssl >/dev/null 2>&1; then
      err "openssl is required to generate a self-signed certificate."
      exit 1
    fi
    log "Generating offline 10-year SSL certificate for ${DOMAIN_NAME}..."
    SAN="DNS:${DOMAIN_NAME},IP:${LOCAL_IP}"
    if [[ "$DOMAIN_NAME" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      SAN="IP:${DOMAIN_NAME}"
    fi
    openssl req -x509 -nodes -newkey rsa:2048 -days 3650 \
      -keyout "$SSL_KEY_PATH" -out "$SSL_CERT_PATH" \
      -subj "/CN=${DOMAIN_NAME}" \
      -addext "subjectAltName=${SAN}" >/dev/null 2>&1
    chmod 600 "$SSL_KEY_PATH"
    ok "Self-signed SSL certificate created at ${SSL_CERT_PATH}"
    PROTO="https"
    ;;
  *)
    prompt_tty "HTTP port [default: 80]: " APP_PORT "80"
    PROTO="http"
    DOMAIN_NAME="$LOCAL_IP"
    ;;
esac

INTRANET_MODE="y"
prompt_tty "Disable external Google STUN servers (recommended for Iran/offline intranet)? [Y/n]: " INTRANET_MODE "y"
DISABLE_EXT_STUN="true"
if [[ ! "$INTRANET_MODE" =~ ^[Yy]$ ]]; then
  DISABLE_EXT_STUN="false"
fi

# 4. Write / update /opt/peloro/.env
ENV_FILE="${INSTALL_DIR}/.env"
if [[ -f "$ENV_FILE" ]]; then
  JWT_SECRET="$(grep '^JWT_SECRET=' "$ENV_FILE" | cut -d= -f2- || true)"
else
  JWT_SECRET=""
fi
if [[ -z "$JWT_SECRET" ]]; then
  JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")"
fi

TURN_URLS_VAL=""
TURN_SECRET_VAL=""
if [[ -f "$ENV_FILE" ]]; then
  TURN_URLS_VAL="$(grep '^TURN_URLS=' "$ENV_FILE" | cut -d= -f2- || true)"
  TURN_SECRET_VAL="$(grep '^TURN_SECRET=' "$ENV_FILE" | cut -d= -f2- || true)"
fi

# Optional offline Coturn setup if coturn is already installed on server
if command -v turnserver >/dev/null 2>&1 && [[ -z "$TURN_URLS_VAL" ]]; then
  CFG_TURN="y"
  prompt_tty "Local Coturn detected! Configure Coturn for offline voice/video calls? [Y/n]: " CFG_TURN "y"
  if [[ "$CFG_TURN" =~ ^[Yy]$ ]]; then
    TURN_SECRET_VAL="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
    TURN_HOST="${DOMAIN_NAME:-$LOCAL_IP}"
    cat > /etc/turnserver.conf <<EOF
listening-port=3478
fingerprint
use-auth-secret
static-auth-secret=${TURN_SECRET_VAL}
realm=${TURN_HOST}
server-name=${TURN_HOST}
external-ip=${LOCAL_IP}
min-port=49152
max-port=65535
no-multicast-peers
no-cli
syslog
EOF
    sed -i 's/^#TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn 2>/dev/null || true
    systemctl enable coturn >/dev/null 2>&1 || true
    systemctl restart coturn || true
    TURN_URLS_VAL="turn:${TURN_HOST}:3478?transport=udp,turn:${TURN_HOST}:3478?transport=tcp"
    ok "Local Coturn configured for ${TURN_HOST}."
  fi
fi

cat > "$ENV_FILE" <<EOF
PORT=${APP_PORT}
HOST=0.0.0.0
JWT_SECRET=${JWT_SECRET}
MAX_UPLOAD_MB=100
DATA_DIR=${INSTALL_DIR}/server/data
UPLOAD_DIR=${INSTALL_DIR}/server/uploads
DOMAIN=${DOMAIN_NAME}
SSL_CERT=${SSL_CERT_PATH}
SSL_KEY=${SSL_KEY_PATH}
TURN_URLS=${TURN_URLS_VAL}
TURN_SECRET=${TURN_SECRET_VAL}
DISABLE_EXTERNAL_STUN=${DISABLE_EXT_STUN}
EOF
chmod 600 "$ENV_FILE"
ok "Saved ${ENV_FILE}"

# Stop nginx only if it holds the exact same port Peloro wants directly
if [[ "$APP_PORT" == "80" || "$APP_PORT" == "443" ]] && systemctl is-active --quiet nginx 2>/dev/null; then
  warn "Nginx is currently running on port 80/443. Stopping nginx so Peloro serves directly on port ${APP_PORT}..."
  systemctl stop nginx || true
fi

# 5. Systemd Service
NODE_BIN="$(command -v node)"
cat > /etc/systemd/system/peloro.service <<EOF
[Unit]
Description=Peloro Messenger (Offline / Self-Hosted)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}/server
EnvironmentFile=${INSTALL_DIR}/.env
ExecStart=${NODE_BIN} ${INSTALL_DIR}/server/dist/index.js
Restart=always
RestartSec=3
LimitNOFILE=65535
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable peloro >/dev/null 2>&1
systemctl restart peloro
sleep 2

if ! systemctl is-active --quiet peloro; then
  err "peloro.service failed to start. Check: journalctl -u peloro -n 40"
  exit 1
fi
ok "peloro.service is active and running!"

# 6. Install management CLI (/usr/local/bin/peloro)
cat > /usr/local/bin/peloro <<'CLIEOF'
#!/usr/bin/env bash
set -euo pipefail
CMD="${1:-help}"
case "$CMD" in
  status)  systemctl status peloro --no-pager ;;
  start|stop|restart) systemctl "$CMD" peloro && echo "Peloro ${CMD}ed." ;;
  logs)    journalctl -u peloro -f -n 80 ;;
  make-admin)
    TARGET_USER="${2:-}"
    if [[ -z "$TARGET_USER" ]]; then
      echo "Usage: sudo peloro make-admin <username>"
      exit 1
    fi
    node -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('/opt/peloro/server/data/peloro.db'); const u = process.argv[1].replace(/^@/, '').toLowerCase(); const r = db.prepare('UPDATE users SET is_admin = 1, verified = 1 WHERE LOWER(username) = ?').run(u); if (!r.changes) { console.error('User not found: ' + u); process.exit(1); } console.log('Promoted @' + u + ' to Super Admin!');" "$TARGET_USER"
    ;;
  uninstall)
    read -rp "Remove Peloro and all data? [y/N]: " CONF </dev/tty
    if [[ "$CONF" =~ ^[Yy]$ ]]; then
      systemctl stop peloro || true
      systemctl disable peloro || true
      rm -f /etc/systemd/system/peloro.service /usr/local/bin/peloro
      systemctl daemon-reload
      rm -rf /opt/peloro
      echo "Peloro removed."
    fi
    ;;
  *)
    echo "Peloro CLI (Offline) — Usage:"
    echo "  peloro status             Show service status"
    echo "  peloro restart            Restart Peloro"
    echo "  peloro logs               Follow live logs"
    echo "  peloro make-admin <user>  Promote user to Super Admin"
    echo "  peloro uninstall          Remove Peloro"
    ;;
esac
CLIEOF
chmod +x /usr/local/bin/peloro

# 7. Firewall (UFW) if active
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow "${APP_PORT}/tcp" >/dev/null 2>&1 || true
  if [[ -n "$TURN_URLS_VAL" ]]; then
    ufw allow 3478/tcp >/dev/null 2>&1 || true
    ufw allow 3478/udp >/dev/null 2>&1 || true
    ufw allow 49152:65535/udp >/dev/null 2>&1 || true
  fi
  ok "UFW firewall updated for port ${APP_PORT}."
fi

URL_PORT=""
if [[ ( "$PROTO" == "https" && "$APP_PORT" != "443" ) || ( "$PROTO" == "http" && "$APP_PORT" != "80" ) ]]; then
  URL_PORT=":${APP_PORT}"
fi

echo ""
echo -e "${GREEN}${BOLD}============================================================${NC}"
echo -e "${GREEN}${BOLD}  ✓ Peloro is installed and running 100% OFFLINE!           ${NC}"
echo -e "${GREEN}${BOLD}============================================================${NC}"
echo -e "  URL:         ${BOLD}${PROTO}://${DOMAIN_NAME}${URL_PORT}${NC}"
echo -e "  Install Dir: ${INSTALL_DIR}"
echo -e "  Commands:    ${CYAN}peloro status | restart | logs | make-admin <user>${NC}"
echo ""
if [[ "$SSL_CHOICE" == "2" ]]; then
  warn "Self-signed SSL is active: on first visit, accept the browser certificate warning to unlock mic, camera & calls."
fi
