# BoardStack Monorepo

Monorepo de producción para la plataforma **BoardStack**, compuesto por aplicaciones independientes sobre infraestructura compartida (**MySQL 8.4**, **Redis 7**, **MinIO / AWS S3**) y un clúster WebSocket de alta concurrencia en **Rust**.

## Estructura del Monorepo

```text
BoardStack/
├── apps/
│   ├── spriteBoard/             # Aplicación principal SpriteBoard (Node.js + Express + Vite + TypeScript)
│   ├── boardAppAdmin/          # Consola administrativa centralizada RBAC, auditoría, backups y moderación
│   └── boardAppTemplate/       # Plantilla base modular para nuevas aplicaciones del ecosistema
├── services/
│   └── boardPlaceWs/           # Servidor WebSocket en Rust (Axum + Tokio + SQLx + Redis Pub/Sub) para lienzos colaborativos
├── database/
│   ├── init.sql                # Esquema central y por aplicación (boardstack_central, boardstack_app_template, boardstack_spriteboard)
│   └── grants.sh               # Creación y permisos de bases de datos al iniciar MySQL
├── .env.example                # Plantilla de variables de entorno (sin secretos)
├── docker-compose.yml          # Orquestación completa de servicios y bases de datos
├── package.json                # Workspaces y scripts del monorepo
└── tsconfig.json               # Referencias TypeScript del monorepo
```

## Puertos por Defecto

| Servicio | Puerto | Descripción |
| --- | --- | --- |
| `board-app-template` | `3000` | Aplicación plantilla base |
| `board-app-admin` | `3001` | Consola de administración |
| `spriteboard` | `3002` | Aplicación web principal **SpriteBoard** |
| `board-place-ws` | `3003` | Clúster WebSocket Rust para lienzos comunitarios |
| `mysql` | `3307` | MySQL 8.4 (mapeado desde 3306 interno) |
| `redis` | `6379` | Redis 7 (sesiones, cuotas Lua, caché L2 y Pub/Sub) |
| `minio` | `9000` / `9001` | Almacenamiento compatible con AWS S3 y consola web |

## Desarrollo y Compilación Local

```bash
npm install
npm run typecheck
npm run build
```

Scripts individuales:
- `npm run dev:spriteboard` / `npm run dev:spriteboard:server`
- `npm run dev:admin` / `npm run dev:admin:server`
- `npm run dev:template` / `npm run dev:template:server`

## Despliegue con Docker Compose

1. Copia `.env.example` a `.env` y configura tus credenciales, llaves de Stripe, Google OAuth, Turnstile, Gemini, SMTP y `SESSION_SECRET` / `BACKUP_ENCRYPTION_KEY`.
2. Levanta toda la plataforma:

```bash
docker compose up --build -d
```

3. Verifica el estado de salud de todos los contenedores:

```bash
docker compose ps
docker compose logs -f
```

4. Para reiniciar completamente desde cero (eliminando volúmenes):

```bash
docker compose down -v
docker compose up --build -d
```
