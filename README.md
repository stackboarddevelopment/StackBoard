# BoardStack

Aplicación web desarrollada con **Node.js**, **TypeScript** y **Docker**, con arquitectura modular basada en componentes (`component-*`) y aplicaciones independientes dentro de `apps/`, donde cada aplicación gestiona su propia base de datos y usuarios.

---

## Estructura del Proyecto

```
boardstack/
├── apps/
│   └── boardAppTemplate/       # Aplicación base descentralizada con su propia BD y usuarios
│       ├── client/             # Código TypeScript del frontend SPA
│       ├── public/             # Archivos estáticos, CSS de componentes e iconos SVG
│       ├── src/server/         # Servidor Express + TypeScript con API y soporte SPA
│       ├── Dockerfile          # Construcción multi-etapa para producción (Node.js 20)
│       ├── index.html          # Shell HTML principal
│       ├── package.json        # Dependencias de la aplicación
│       └── vite.config.ts      # Configuración de Vite
├── database/
│   ├── init.sql                # Esquema descentralizado de boardstack_app_template
│   └── grants.sh               # Permisos iniciales de base de datos en MySQL
├── docker-compose.yml          # Orquestación de MySQL, Redis, MinIO y aplicaciones
└── package.json                # Workspaces del monorepo
```

---

## Ejecución Local

### 1. Desarrollo con Vite (recarga rápida HMR)
```bash
npm run dev
```

### 2. Construcción para Producción
```bash
npm run build
```

### 3. Ejecución del Servidor Node.js
```bash
npm run start
```
El servidor Express se iniciará en `http://localhost:3000`.

---

## Ejecución con Docker

### Construir y levantar con Docker Compose
```bash
docker compose up --build -d
```
La aplicación estará disponible en `http://localhost:3000` y la consola de MinIO en `http://localhost:9001`.

Para verificar el estado y los logs:
```bash
docker compose ps
docker compose logs -f
```

Para detener los servicios:
```bash
docker compose down
```
