#!/usr/bin/env bash
# deploy/install.sh — one-shot installer for Ubuntu 22.04+ / Oracle Linux 9 / Debian 12.
#
# Run this on a FRESH VM as root (or with sudo). It will:
#   1. Install Node 20, Caddy, git
#   2. Create a 'rayvolume' system user
#   3. Clone (or pull) the repo into /opt/rayvolume
#   4. npm install + build (root + src/)
#   5. Create /data dirs (mount your block volume here BEFORE running)
#   6. Install systemd services + nightly cleanup timer
#   7. Configure Caddy reverse proxy with auto-HTTPS
#
# BEFORE RUNNING:
#   - Edit DOMAIN below (or pass as arg: ./install.sh yourdomain.com)
#   - Mount your persistent block volume at /data (Oracle: ext4, Hetzner: ext4)
#   - Have your secrets ready — installer will create /etc/rayvolume/secrets.env
#     from the template; you must edit it before starting the service.

set -euo pipefail

DOMAIN="${1:-}"
REPO_URL="${REPO_URL:-https://github.com/forricherforpoorerllc-spec/v0-raydium-trading-bot.git}"
APP_DIR="/opt/rayvolume"
DATA_DIR="/data"
SERVICE_USER="rayvolume"

if [[ $EUID -ne 0 ]]; then
  echo "Run as root (sudo bash deploy/install.sh)"
  exit 1
fi

echo "[1/7] Installing system packages..."
if command -v apt-get >/dev/null; then
  apt-get update -qq
  apt-get install -y -qq curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https ufw
  # Node 20
  if ! command -v node >/dev/null || [[ "$(node -v)" != v20* ]]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y -qq nodejs
  fi
  # Caddy
  if ! command -v caddy >/dev/null; then
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
    apt-get update -qq
    apt-get install -y -qq caddy
  fi
elif command -v dnf >/dev/null; then
  dnf install -y -q curl git
  if ! command -v node >/dev/null || [[ "$(node -v)" != v20* ]]; then
    curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
    dnf install -y -q nodejs
  fi
  if ! command -v caddy >/dev/null; then
    dnf install -y -q 'dnf-command(copr)'
    dnf copr enable -y @caddy/caddy
    dnf install -y -q caddy
  fi
fi

echo "[2/7] Creating service user..."
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
fi

echo "[3/7] Cloning / updating repo..."
if [[ ! -d "$APP_DIR/.git" ]]; then
  git clone "$REPO_URL" "$APP_DIR"
else
  git -C "$APP_DIR" fetch --quiet
  git -C "$APP_DIR" reset --hard origin/main
fi
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"

echo "[4/7] Installing deps & building (this takes a few minutes)..."
sudo -u "$SERVICE_USER" -- bash -c "cd $APP_DIR && npm install --no-audit --no-fund && npm run build"

echo "[5/7] Setting up persistent data dirs..."
mkdir -p "$DATA_DIR/sessions" "$DATA_DIR/wallet-recovery" "$DATA_DIR/users"
chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"
chmod 700 "$DATA_DIR/wallet-recovery"

echo "[6/7] Installing systemd units..."
mkdir -p /etc/rayvolume
if [[ ! -f /etc/rayvolume/secrets.env ]]; then
  cp "$APP_DIR/deploy/secrets.env.example" /etc/rayvolume/secrets.env
  chmod 600 /etc/rayvolume/secrets.env
  echo "  >>> Edit /etc/rayvolume/secrets.env with your real values BEFORE starting the service"
fi

cp "$APP_DIR/deploy/rayvolume.service"          /etc/systemd/system/rayvolume.service
cp "$APP_DIR/deploy/rayvolume-cleanup.service"  /etc/systemd/system/rayvolume-cleanup.service
cp "$APP_DIR/deploy/rayvolume-cleanup.timer"    /etc/systemd/system/rayvolume-cleanup.timer
systemctl daemon-reload
systemctl enable rayvolume-cleanup.timer
systemctl start  rayvolume-cleanup.timer

echo "[7/7] Configuring Caddy..."
if [[ -n "$DOMAIN" ]]; then
  sed "s/rayvolume.example.com/$DOMAIN/g" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/Caddyfile
else
  cp "$APP_DIR/deploy/Caddyfile" /etc/caddy/Caddyfile
  echo "  >>> Edit /etc/caddy/Caddyfile and replace rayvolume.example.com with your domain"
fi
systemctl enable caddy
systemctl restart caddy

# Firewall — open only what we need
if command -v ufw >/dev/null; then
  ufw allow OpenSSH || true
  ufw allow 80/tcp  || true
  ufw allow 443/tcp || true
  ufw --force enable || true
fi

cat <<EOF

══════════════════════════════════════════════════════════════════════════════
  Install complete.

  Next steps:
    1. Edit /etc/rayvolume/secrets.env  (RPC_URL, SESSION_ENCRYPTION_KEY,
       ADMIN_TOKEN, ADMIN_CONSOLE_PATH, PLATFORM_FEE_WALLET)
    2. Point your domain's A record to this server's IP
    3. systemctl start rayvolume
    4. systemctl status rayvolume
    5. Tail logs: journalctl -u rayvolume -f
    6. Health check: curl http://localhost:3000/api/health

  Updates later:
    cd $APP_DIR && sudo -u $SERVICE_USER git pull && \\
      sudo -u $SERVICE_USER npm install && \\
      sudo -u $SERVICE_USER npm run build && \\
      systemctl restart rayvolume
══════════════════════════════════════════════════════════════════════════════
EOF
