#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Peloro Messenger — One-Line Installer for Ubuntu 22.04 / 24.04 / 26.04
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/farazghri-cloud/peloro/main/install.sh | sudo bash
# ==============================================================================

REPO_URL="${PELORO_REPO:-https://github.com/farazghri-cloud/peloro.git}"
INSTALL_DIR="/opt/peloro"
NODE_VERSION="22.14.0"
APP_PORT="3000"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

log()  { echo -e "${CYAN}[Peloro]${NC} $*"; }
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

check_root() {
  if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    err "Please run this installer as root (use: sudo bash)."
    exit 1
  fi
}

check_os() {
  if [[ -f /etc/os-release ]]; then
    # shellcheck disable=SC1091
    source /etc/os-release
    log "Detected OS: ${PRETTY_NAME:-Unknown}"
    if [[ "${ID:-}" == "ubuntu" ]]; then
      case "${VERSION_ID:-}" in
        22.04|24.04|26.04)
          ok "Ubuntu ${VERSION_ID} is officially supported."
          ;;
        *)
          warn "Ubuntu ${VERSION_ID:-unknown} detected (tested on 22.04, 24.04, 26.04). Continuing..."
          ;;
      esac
    else
      warn "Non-Ubuntu OS detected (${ID:-unknown}). Continuing assuming Debian/Ubuntu apt compatibility..."
    fi
  fi
}

wait_for_apt() {
  local waited=0
  while fuser /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock >/dev/null 2>&1; do
    if [[ "$waited" -eq 0 ]]; then
      warn "Waiting for another apt/dpkg process (Ubuntu background updates) to finish..."
    fi
    sleep 3
    waited=$((waited + 3))
    if [[ "$waited" -ge 180 ]]; then
      warn "apt lock wait timed out after 180s; proceeding with DPkg::Lock::Timeout..."
      break
    fi
  done
}

install_system_deps() {
  log "Updating apt repositories and installing base dependencies..."
  export DEBIAN_FRONTEND=noninteractive
  wait_for_apt
  apt-get -o DPkg::Lock::Timeout=180 update -qq
  apt-get -o DPkg::Lock::Timeout=180 install -y -qq curl git nginx ca-certificates xz-utils openssl dnsutils >/dev/null
  ok "Base packages installed."
}

install_nodejs() {
  local need_install=1
  if command -v node >/dev/null 2>&1; then
    local cur_ver major minor
    cur_ver="$(node -v | sed 's/^v//')"
    major="$(echo "$cur_ver" | cut -d. -f1)"
    minor="$(echo "$cur_ver" | cut -d. -f2)"
    if [[ "$major" -gt 22 ]] || [[ "$major" -eq 22 && "$minor" -ge 13 ]]; then
      ok "Node.js v${cur_ver} already satisfies requirement (>= 22.13 for built-in SQLite)."
      need_install=0
    fi
  fi

  if [[ "$need_install" -eq 1 ]]; then
    local arch node_arch
    arch="$(uname -m)"
    case "$arch" in
      x86_64|amd64)  node_arch="x64" ;;
      aarch64|arm64) node_arch="arm64" ;;
      *)
        err "Unsupported CPU architecture: $arch"
        exit 1
        ;;
    esac

    log "Installing Node.js v${NODE_VERSION} (${node_arch}) from nodejs.org..."
    local tarball="node-v${NODE_VERSION}-linux-${node_arch}.tar.xz"
    local tmp_dir
    tmp_dir="$(mktemp -d)"
    curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${tarball}" -o "${tmp_dir}/${tarball}"
    tar -xJf "${tmp_dir}/${tarball}" -C /usr/local --strip-components=1
    rm -rf "$tmp_dir"
    hash -r
    ok "Node.js $(node -v) and npm $(npm -v) installed."
  fi
}

fetch_and_build_peloro() {
  if [[ -d "${INSTALL_DIR}/.git" ]]; then
    log "Updating existing Peloro installation in ${INSTALL_DIR}..."
    git -C "$INSTALL_DIR" fetch --all --prune
    git -C "$INSTALL_DIR" reset --hard origin/main
  else
    log "Cloning Peloro into ${INSTALL_DIR}..."
    rm -rf "$INSTALL_DIR"
    git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
  fi

  mkdir -p "${INSTALL_DIR}/server/data" "${INSTALL_DIR}/server/uploads"

  log "Installing server dependencies..."
  npm --prefix "${INSTALL_DIR}/server" install --no-audit --no-fund

  log "Installing client dependencies..."
  npm --prefix "${INSTALL_DIR}/client" install --no-audit --no-fund

  log "Building Peloro frontend & backend..."
  npm --prefix "${INSTALL_DIR}/client" run build
  npm --prefix "${INSTALL_DIR}/server" run build
  ok "Peloro built successfully."
}

ensure_env_file() {
  local env_file="${INSTALL_DIR}/.env"
  if [[ ! -f "$env_file" ]]; then
    local jwt_secret
    jwt_secret="$(openssl rand -hex 48)"
    cat > "$env_file" <<EOF
PORT=${APP_PORT}
HOST=127.0.0.1
JWT_SECRET=${jwt_secret}
MAX_UPLOAD_MB=100
DATA_DIR=${INSTALL_DIR}/server/data
UPLOAD_DIR=${INSTALL_DIR}/server/uploads
DOMAIN=
TURN_URLS=
TURN_SECRET=
EOF
    chmod 600 "$env_file"
    ok "Generated ${env_file} with secure random JWT_SECRET."
  else
    ok "Preserving existing ${env_file}."
  fi
}

set_env_var() {
  local key="$1"
  local val="$2"
  local env_file="${INSTALL_DIR}/.env"
  if grep -q "^${key}=" "$env_file"; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$env_file"
  else
    echo "${key}=${val}" >> "$env_file"
  fi
}

configure_systemd() {
  local node_bin
  node_bin="$(command -v node)"

  cat > /etc/systemd/system/peloro.service <<EOF
[Unit]
Description=Peloro Self-Hosted Real-Time Messenger
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}/server
EnvironmentFile=${INSTALL_DIR}/.env
ExecStart=${node_bin} ${INSTALL_DIR}/server/dist/index.js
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
  if systemctl is-active --quiet peloro; then
    ok "peloro.service is active and running."
  else
    err "peloro.service failed to start. Check logs with: journalctl -u peloro -n 50"
    exit 1
  fi
}

write_nginx_http() {
  local server_name="$1"
  local listen_port="${2:-80}"

  cat > /etc/nginx/sites-available/peloro <<EOF
server {
    listen ${listen_port};
    listen [::]:${listen_port};
    server_name ${server_name};

    client_max_body_size 120M;

    location / {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
        proxy_buffering off;
    }
}
EOF

  rm -f /etc/nginx/sites-enabled/default
  ln -sf /etc/nginx/sites-available/peloro /etc/nginx/sites-enabled/peloro
  nginx -t
  systemctl enable nginx >/dev/null 2>&1
  systemctl reload nginx || systemctl restart nginx
  ok "Nginx configured for ${server_name} (port ${listen_port})."
}

setup_ssl() {
  local domain="$1"
  local email="${2:-}"

  log "Installing Certbot for Let's Encrypt SSL..."
  export DEBIAN_FRONTEND=noninteractive
  wait_for_apt
  apt-get -o DPkg::Lock::Timeout=180 install -y -qq certbot python3-certbot-nginx >/dev/null

  write_nginx_http "$domain" 80

  local certbot_args=(
    --nginx
    -d "$domain"
    --non-interactive
    --agree-tos
    --redirect
  )
  if [[ -n "$email" ]]; then
    certbot_args+=(-m "$email")
  else
    certbot_args+=(--register-unsafely-without-email)
  fi

  log "Requesting Let's Encrypt SSL certificate for ${domain}..."
  if certbot "${certbot_args[@]}"; then
    set_env_var "DOMAIN" "$domain"
    systemctl enable certbot.timer >/dev/null 2>&1 || true
    ok "SSL certificate issued and auto-renewal enabled for https://${domain}!"
    return 0
  else
    err "Certbot failed to issue SSL certificate for ${domain}."
    warn "Make sure DNS A record for ${domain} points to this server IP and port 80 is reachable."
    warn "You can retry anytime later by running: sudo peloro enable-ssl"
    return 1
  fi
}

setup_coturn() {
  local domain="$1"
  log "Installing and configuring Coturn (STUN/TURN) for reliable WebRTC calls..."
  export DEBIAN_FRONTEND=noninteractive
  wait_for_apt
  apt-get -o DPkg::Lock::Timeout=180 install -y -qq coturn >/dev/null

  local turn_secret pub_ip
  turn_secret="$(openssl rand -hex 32)"
  pub_ip="$(curl -4fsSL --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"

  sed -i 's/^#TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn 2>/dev/null || true

  cat > /etc/turnserver.conf <<EOF
listening-port=3478
tls-listening-port=5349
fingerprint
use-auth-secret
static-auth-secret=${turn_secret}
realm=${domain}
server-name=${domain}
external-ip=${pub_ip}
min-port=49152
max-port=65535
no-multicast-peers
no-cli
syslog
EOF

  if [[ -f "/etc/letsencrypt/live/${domain}/fullchain.pem" ]]; then
    cat >> /etc/turnserver.conf <<EOF
cert=/etc/letsencrypt/live/${domain}/fullchain.pem
pkey=/etc/letsencrypt/live/${domain}/privkey.pem
EOF
  fi

  systemctl enable coturn >/dev/null 2>&1 || true
  systemctl restart coturn || true

  set_env_var "TURN_URLS" "turn:${domain}:3478?transport=udp,turn:${domain}:3478?transport=tcp"
  set_env_var "TURN_SECRET" "${turn_secret}"
  systemctl restart peloro

  if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
    ufw allow 3478/tcp >/dev/null 2>&1 || true
    ufw allow 3478/udp >/dev/null 2>&1 || true
    ufw allow 5349/tcp >/dev/null 2>&1 || true
    ufw allow 49152:65535/udp >/dev/null 2>&1 || true
  fi

  ok "Coturn TURN server configured for ${domain}."
}

configure_firewall() {
  local port="${1:-80}"
  if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
    ufw allow 80/tcp >/dev/null 2>&1 || true
    ufw allow 443/tcp >/dev/null 2>&1 || true
    if [[ "$port" != "80" && "$port" != "443" ]]; then
      ufw allow "${port}/tcp" >/dev/null 2>&1 || true
    fi
    ok "UFW firewall rules updated."
  fi
}

install_cli() {
  cat > /usr/local/bin/peloro <<'CLIEOF'
#!/usr/bin/env bash
set -euo pipefail

INSTALL_DIR="/opt/peloro"
CMD="${1:-help}"

case "$CMD" in
  status)
    systemctl status peloro --no-pager
    ;;
  start|stop|restart)
    systemctl "$CMD" peloro
    echo "Peloro ${CMD}ed."
    ;;
  logs)
    journalctl -u peloro -f -n 80
    ;;
  update)
    git -C "$INSTALL_DIR" fetch --all --prune
    git -C "$INSTALL_DIR" reset --hard origin/main
    npm --prefix "${INSTALL_DIR}/server" install --no-audit --no-fund
    npm --prefix "${INSTALL_DIR}/client" install --no-audit --no-fund
    npm --prefix "${INSTALL_DIR}/client" run build
    npm --prefix "${INSTALL_DIR}/server" run build
    systemctl restart peloro
    echo "Peloro updated and restarted!"
    ;;
  make-admin)
    TARGET_USER="${2:-}"
    if [[ -z "$TARGET_USER" ]]; then
      echo "Usage: sudo peloro make-admin <username>"
      exit 1
    fi
    node -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('/opt/peloro/server/data/peloro.db'); const u = process.argv[1].replace(/^@/, '').toLowerCase(); const r = db.prepare('UPDATE users SET is_admin = 1, verified = 1 WHERE LOWER(username) = ?').run(u); if (!r.changes) { console.error('User not found: ' + u); process.exit(1); } console.log('Promoted @' + u + ' to Super Admin!');" "$TARGET_USER"
    ;;
  enable-ssl)
    if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
      echo "Run with sudo: sudo peloro enable-ssl"
      exit 1
    fi
    read -rp "Enter domain/subdomain (e.g. chat.example.com): " DOMAIN </dev/tty
    read -rp "Email for Let's Encrypt (optional, press Enter to skip): " EMAIL </dev/tty
    apt-get -o DPkg::Lock::Timeout=180 update -qq && apt-get -o DPkg::Lock::Timeout=180 install -y -qq certbot python3-certbot-nginx >/dev/null
    cat > /etc/nginx/sites-available/peloro <<NGX
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};
    client_max_body_size 120M;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
        proxy_buffering off;
    }
}
NGX
    ln -sf /etc/nginx/sites-available/peloro /etc/nginx/sites-enabled/peloro
    nginx -t && systemctl reload nginx
    if [[ -n "$EMAIL" ]]; then
      certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect -m "$EMAIL"
    else
      certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect --register-unsafely-without-email
    fi
    sed -i "s|^DOMAIN=.*|DOMAIN=${DOMAIN}|" "${INSTALL_DIR}/.env"
    systemctl restart peloro
    echo "SSL enabled at https://${DOMAIN}"
    ;;
  uninstall)
    if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
      echo "Run with sudo: sudo peloro uninstall"
      exit 1
    fi
    read -rp "Remove Peloro and all chat data? [y/N]: " CONF </dev/tty
    if [[ "$CONF" =~ ^[Yy]$ ]]; then
      systemctl stop peloro || true
      systemctl disable peloro || true
      rm -f /etc/systemd/system/peloro.service
      rm -f /etc/nginx/sites-enabled/peloro /etc/nginx/sites-available/peloro
      systemctl daemon-reload
      systemctl reload nginx || true
      rm -rf "$INSTALL_DIR" /usr/local/bin/peloro
      echo "Peloro removed."
    fi
    ;;
  *)
    echo "Peloro CLI — Usage:"
    echo "  peloro status       Show service status"
    echo "  peloro restart      Restart Peloro server"
    echo "  peloro logs         Follow live logs"
    echo "  peloro update       Pull latest version & rebuild"
    echo "  peloro make-admin   Promote a user to Super Admin (peloro make-admin <username>)"
    echo "  peloro enable-ssl   Configure domain & Let's Encrypt SSL"
    echo "  peloro uninstall    Remove Peloro from server"
    ;;
esac
CLIEOF

  chmod +x /usr/local/bin/peloro
  ok "Installed management CLI: peloro"
}

main() {
  echo -e "${BOLD}${CYAN}"
  echo "============================================================"
  echo "       Peloro Messenger — Automated Ubuntu Installer        "
  echo "    Chat • Voice • Video Notes • Voice & Video Calls        "
  echo "============================================================"
  echo -e "${NC}"

  check_root
  check_os
  install_system_deps
  install_nodejs
  fetch_and_build_peloro
  ensure_env_file
  configure_systemd
  install_cli

  echo ""
  echo -e "${BOLD}SSL / HTTPS Configuration:${NC}"
  echo "  Note: Browsers require HTTPS (SSL) for microphone, camera, voice notes,"
  echo "        video notes, and voice/video calls on remote servers."
  echo ""

  local enable_ssl="n"
  prompt_tty "Do you want to enable SSL (HTTPS) with a domain/subdomain? [y/N]: " enable_ssl "n"

  local final_url=""
  local pub_ip
  pub_ip="$(curl -4fsSL --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"

  if [[ "$enable_ssl" =~ ^[Yy]$ ]]; then
    local domain=""
    while true; do
      prompt_tty "Enter your domain or subdomain (e.g. chat.example.com): " domain ""
      domain="$(echo "$domain" | tr '[:upper:]' '[:lower:]' | sed 's|^https\?://||; s|/.*||; s|[[:space:]]||g')"
      if [[ "$domain" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; then
        break
      fi
      warn "Invalid domain format. Example: chat.yourdomain.com"
    done

    local resolved_ip
    resolved_ip="$(dig +short A "$domain" | head -n1 || true)"
    if [[ -n "$resolved_ip" && -n "$pub_ip" && "$resolved_ip" != "$pub_ip" ]]; then
      warn "DNS for ${domain} currently resolves to ${resolved_ip}, while this server IP is ${pub_ip}."
      local cont="y"
      prompt_tty "Continue requesting SSL anyway? [Y/n]: " cont "y"
      if [[ ! "$cont" =~ ^[Yy]$ ]]; then
        warn "Skipping SSL for now; setting up HTTP. Run 'sudo peloro enable-ssl' after updating DNS."
        write_nginx_http "$domain" 80
        configure_firewall 80
        final_url="http://${domain}"
      fi
    fi

    if [[ -z "$final_url" ]]; then
      local email=""
      prompt_tty "Email for Let's Encrypt certificate notices (optional, Enter to skip): " email ""
      configure_firewall 80
      if setup_ssl "$domain" "$email"; then
        final_url="https://${domain}"
        local install_turn="y"
        prompt_tty "Install Coturn TURN server for reliable voice/video calls across firewalls? [Y/n]: " install_turn "y"
        if [[ "$install_turn" =~ ^[Yy]$ ]]; then
          setup_coturn "$domain"
        fi
      else
        final_url="http://${domain}"
      fi
    fi
  else
    local http_port="80"
    prompt_tty "Enter HTTP port to expose Peloro on [default: 80]: " http_port "80"
    if ! [[ "$http_port" =~ ^[0-9]+$ ]]; then
      http_port="80"
    fi
    write_nginx_http "_" "$http_port"
    configure_firewall "$http_port"
    if [[ "$http_port" == "80" ]]; then
      final_url="http://${pub_ip}"
    else
      final_url="http://${pub_ip}:${http_port}"
    fi
    warn "Installed without SSL. You can activate SSL later anytime with: sudo peloro enable-ssl"
  fi

  echo ""
  echo -e "${GREEN}${BOLD}============================================================${NC}"
  echo -e "${GREEN}${BOLD}  ✓ Peloro Messenger is installed and running!              ${NC}"
  echo -e "${GREEN}${BOLD}============================================================${NC}"
  echo -e "  URL:         ${BOLD}${final_url}${NC}"
  echo -e "  Install Dir: ${INSTALL_DIR}"
  echo -e "  Commands:    ${CYAN}peloro status | restart | logs | update | enable-ssl${NC}"
  echo ""
}

main "$@"
