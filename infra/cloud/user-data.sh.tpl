#!/bin/bash
# Bootstraps the SwiftDrop demo stack. Progress: /var/log/swiftdrop-bootstrap.log
exec > >(tee -a /var/log/swiftdrop-bootstrap.log) 2>&1
set -eux

export DEBIAN_FRONTEND=noninteractive

# 8 GB swap as a safety net while Maven builds run
fallocate -l 8G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

apt-get update
apt-get install -y docker.io docker-compose-v2 git openssl
systemctl enable --now docker

cd /opt
git clone --depth 1 --branch ${branch} ${repo_url} swiftdrop
cd swiftdrop

# The defaults in docker-compose.yml are development values that are public in the repository, so the
# server gets its own random secrets. Not traced (set +x) so they never reach the bootstrap log.
set +x
rand() { head -c 96 /dev/urandom | base64 | tr -d '/+=\n' | cut -c1-"$1"; }
# RS256 signing key of the Identity service, kept across restarts (one line, newlines written as \n).
JWT_KEY="$(openssl genrsa 2048 2>/dev/null | awk 'NF {sub(/\r/, ""); printf "%s\\n", $0}')"

# Public URLs: browsers reach the frontends on 4201/4202, so CORS + links must use the public IP.
cat > .env <<EOF
FRONTEND_URL=http://${public_ip}:4201
PUBLIC_TRACKING_URL=http://${public_ip}:4201/track
IDENTITY_CORS_ALLOWED_ORIGINS=http://${public_ip}:4201,http://${public_ip}:4202
MERCHANT_CORS_ALLOWED_ORIGINS=http://${public_ip}:4201,http://${public_ip}:4202
DISPATCH_CORS_ALLOWED_ORIGINS=http://${public_ip}:4201,http://${public_ip}:4202
TRACKING_CORS_ALLOWED_ORIGINS=http://${public_ip}:4201,http://${public_ip}:4202
NOTIFICATION_CORS_ALLOWED_ORIGINS=http://${public_ip}:4201,http://${public_ip}:4202
WEBHOOK_CORS_ALLOWED_ORIGINS=http://${public_ip}:4201,http://${public_ip}:4202
COURIER_CORS_ALLOWED_ORIGINS=http://${public_ip}:4201,http://${public_ip}:4202
GATEWAY_CORS_ALLOWED_ORIGINS=http://${public_ip}:4201,http://${public_ip}:4202

# No development token routes, production Angular builds.
GATEWAY_DEV_ROUTES=false
ADMIN_CONSOLE_CONFIGURATION=production
MERCHANT_PORTAL_CONFIGURATION=production

# Generated secrets.
POSTGRES_PASSWORD=$(rand 32)
SERVICE_DB_PASSWORD=$(rand 32)
RABBITMQ_PASSWORD=$(rand 32)
REDIS_PASSWORD=$(rand 32)
INTERNAL_API_TOKEN=$(rand 48)
DEV_JWT_HMAC_SECRET=$(rand 48)
MERCHANT_TOKEN_SECRET=$(rand 48)
WEBHOOK_ENCRYPTION_KEY=$(openssl rand -base64 32)
JWT_PRIVATE_KEY_PEM=$JWT_KEY
GRAFANA_ADMIN_PASSWORD=$(rand 24)
EOF
chmod 600 .env
set -x

docker compose up -d --build
echo "SWIFTDROP BOOTSTRAP DONE"
