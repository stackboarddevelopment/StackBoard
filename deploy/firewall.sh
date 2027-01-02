#!/usr/bin/env bash
set -euo pipefail

if ! command -v ufw >/dev/null 2>&1; then
  echo "UFW is not installed. Install it with: sudo apt-get install -y ufw" >&2
  exit 1
fi

ufw default deny incoming
ufw default allow outgoing

ufw allow 22/tcp comment "SSH"
ufw allow 80/tcp comment "HTTP for Let's Encrypt redirect"
ufw allow 443/tcp comment "HTTPS"
ufw allow 443/udp comment "HTTP3 QUIC"

ufw deny 3306/tcp comment "Block MySQL"
ufw deny 3307/tcp comment "Block MySQL host port"
ufw deny 6379/tcp comment "Block Redis"
ufw deny 9000/tcp comment "Block S3 API"
ufw deny 9001/tcp comment "Block S3 Console"
ufw deny 3000/tcp comment "Block App Template internal"
ufw deny 3002/tcp comment "Block AppOne internal"

ufw --force enable
ufw status verbose
