# Multi-VPS Deployment & Scaling Guide

## 1. Single-VPS Start (Day 1)
Run all services on one VPS with:
```bash
docker compose up -d --build
```
Place `deploy/nginx/boardstack.conf` behind TLS (Certbot / Cloudflare) and set `APP_TEMPLATE_URL` and `ADMIN_APP_URL` to your HTTPS domains.

## 2. Adding API VPS Nodes (Horizontal Scale)
Because distributed locks and Redis rate limiters synchronize all instances:
1. Keep MySQL, Redis, and S3 (or managed AWS S3 / RDS / ElastiCache) reachable over a private VPC or WireGuard mesh from worker VPS nodes.
2. On a new **API VPS**, copy `.env` (pointing `DB_HOST`, `REDIS_HOST`, `AWS_S3_ENDPOINT` to the Data VPS private IP) and run:
   ```bash
   docker compose -f deploy/docker-compose.api.yml up -d --build
   ```
3. Add `server <private-ip>:<port> max_fails=3 fail_timeout=10s;` to the corresponding `upstream` block (`board_template_api` or `board_admin_api`) in `deploy/nginx/boardstack.conf` and reload Nginx (`nginx -s reload`).

## 3. Existing Database Migration
If upgrading an already-initialized MySQL database, apply `database/migrations/2026_scale_indexes.sql`.
