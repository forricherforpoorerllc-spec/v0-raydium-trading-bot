# RayVolume deployment

This folder contains everything to deploy on a single Linux VM (Oracle Cloud Always Free, Hetzner CX22, any Ubuntu/Debian/Oracle Linux 9 box).

## Files

| File | Purpose |
|---|---|
| `install.sh` | One-shot installer. Run as root on a fresh VM. |
| `rayvolume.service` | systemd unit for the Next.js server. |
| `rayvolume-cleanup.service` + `.timer` | Nightly cleanup of old sessions. |
| `Caddyfile` | Auto-HTTPS reverse proxy (Let's Encrypt). |
| `secrets.env.example` | Template for `/etc/rayvolume/secrets.env`. |

## Quick deploy (Oracle / Hetzner / any VPS)

```bash
# 1. SSH in as root (or use sudo)
ssh ubuntu@your.server.ip

# 2. Mount your persistent volume at /data BEFORE installing
#    Oracle: attach a block volume, format ext4, mount at /data
#    Hetzner: attach a volume, mount at /data
#    Single-disk VPS: skip this, /data will live on root disk

# 3. Run installer
curl -fsSL https://raw.githubusercontent.com/forricherforpoorerllc-spec/v0-raydium-trading-bot/main/deploy/install.sh \
  | sudo bash -s yourdomain.com

# 4. Fill in secrets
sudo nano /etc/rayvolume/secrets.env
#    Set RPC_URL (Helius free tier), SESSION_ENCRYPTION_KEY (openssl rand -hex 32),
#    OWNER_TOKEN, OWNER_CONSOLE_PATH, PLATFORM_FEE_WALLET (your Solana address)

# 5. Start service
sudo systemctl start rayvolume
sudo systemctl status rayvolume

# 6. Watch logs
sudo journalctl -u rayvolume -f
```

## Updates

```bash
cd /opt/rayvolume
sudo -u rayvolume git pull
sudo -u rayvolume npm install
sudo -u rayvolume npm run build
sudo systemctl restart rayvolume
```

## Capacity tuning

Each active trading session = ~150MB RAM (ts-node + Raydium SDK). The systemd unit defaults to:

- `MAX_ACTIVE_SESSIONS_PER_USER=2`
- `MAX_ACTIVE_SESSIONS_GLOBAL=20`
- `MemoryMax=3500M`

**Edit `deploy/rayvolume.service` to match your box:**

| Box | RAM | `MAX_ACTIVE_SESSIONS_GLOBAL` | `MemoryMax` |
|---|---|---|---|
| Hetzner CX22 | 4GB | 15 | 3500M |
| Oracle Always Free (ARM) | 24GB | 100 | 22000M |
| Hetzner CCX13 | 8GB | 35 | 7000M |

## Verifying the deployment

```bash
# Health endpoint — returns 200 OK with stats
curl http://localhost:3000/api/health

# Active session count
curl http://localhost:3000/api/health | jq .activeSessions

# Disk space on persistent volume
df -h /data
```

## Backups (do this!)

The two things you cannot lose:

1. `/etc/rayvolume/secrets.env` — especially `SESSION_ENCRYPTION_KEY`
2. `/data/wallet-recovery/` — every wallet ever generated, encrypted

Simple daily backup with restic / rsync to a remote bucket:

```bash
# Example: rsync to another VM
rsync -avz --delete /data/wallet-recovery/ backup@otherhost:/backups/rayvolume/
```
