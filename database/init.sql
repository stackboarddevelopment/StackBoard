CREATE DATABASE IF NOT EXISTS boardstack_central CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE boardstack_central;

CREATE TABLE IF NOT EXISTS apps (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  slug VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  base_url VARCHAR(255) NULL,
  icon VARCHAR(64) NOT NULL DEFAULT 'apps',
  db_name VARCHAR(64) NULL,
  is_admin_app BOOLEAN NOT NULL DEFAULT FALSE,
  allow_self_registration BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_apps_code (code),
  INDEX idx_apps_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid VARCHAR(36) NULL UNIQUE,
  username VARCHAR(50) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NULL,
  google_id VARCHAR(255) NULL UNIQUE,
  google_email VARCHAR(255) NULL,
  avatar_url VARCHAR(512) NULL,
  status ENUM('active', 'suspended', 'disabled') NOT NULL DEFAULT 'active',
  two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  two_factor_secret VARCHAR(255) NULL,
  two_factor_recovery_codes TEXT NULL,
  registration_ip VARCHAR(45) NULL,
  last_login_ip VARCHAR(45) NULL,
  last_login_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id INT PRIMARY KEY,
  theme VARCHAR(20) NOT NULL DEFAULT 'light',
  language VARCHAR(10) NOT NULL DEFAULT 'es',
  reduce_motion BOOLEAN NOT NULL DEFAULT FALSE,
  high_contrast BOOLEAN NOT NULL DEFAULT FALSE,
  extended_alerts BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_apps (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  app_id INT NOT NULL,
  status ENUM('active', 'invited', 'suspended', 'revoked') NOT NULL DEFAULT 'active',
  enrolled_via ENUM('self_register', 'google_oauth', 'auto_sso', 'admin_assigned', 'seed') NOT NULL DEFAULT 'self_register',
  first_access_at TIMESTAMP NULL,
  last_access_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_app (user_id, app_id),
  INDEX idx_user_apps_user (user_id),
  INDEX idx_user_apps_app_status (app_id, status),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (app_id) REFERENCES apps(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  category ENUM('platform', 'support', 'engineering', 'data', 'finance', 'operations', 'general') NOT NULL DEFAULT 'general',
  default_scope ENUM('global', 'app', 'both') NOT NULL DEFAULT 'both',
  can_access_admin BOOLEAN NOT NULL DEFAULT FALSE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_roles_code (code),
  INDEX idx_roles_category (category),
  INDEX idx_roles_admin (can_access_admin)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS permissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(100) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(255) NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'general',
  scope_type ENUM('global', 'app', 'both') NOT NULL DEFAULT 'both',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_permission_code (code),
  INDEX idx_permission_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INT NOT NULL,
  permission_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (role_id, permission_id),
  INDEX idx_rp_role (role_id),
  INDEX idx_rp_permission (permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_roles (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  role_id INT NOT NULL,
  app_id INT NULL,
  scope_key VARCHAR(32) GENERATED ALWAYS AS (IFNULL(CAST(app_id AS CHAR), 'GLOBAL')) VIRTUAL,
  assigned_by INT NULL,
  assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP NULL,
  UNIQUE KEY uq_user_role_scope (user_id, role_id, scope_key),
  INDEX idx_ur_user (user_id),
  INDEX idx_ur_role (role_id),
  INDEX idx_ur_app (app_id),
  INDEX idx_ur_user_app (user_id, app_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (app_id) REFERENCES apps(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_admin_pages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  app_id INT NULL,
  scope_key VARCHAR(32) GENERATED ALWAYS AS (IFNULL(CAST(app_id AS CHAR), 'GLOBAL')) VIRTUAL,
  module_key VARCHAR(64) NOT NULL,
  label_key VARCHAR(120) NOT NULL,
  icon VARCHAR(64) NOT NULL DEFAULT 'dashboard',
  route_path VARCHAR(120) NOT NULL,
  required_permission VARCHAR(100) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_app_module (scope_key, module_key),
  INDEX idx_aap_app_order (app_id, sort_order),
  FOREIGN KEY (app_id) REFERENCES apps(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS verification_codes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  code VARCHAR(10) NOT NULL,
  type ENUM('register', 'password_reset', 'email_change') NOT NULL DEFAULT 'register',
  app_code VARCHAR(50) NULL,
  payload JSON NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_email_type (email, type),
  INDEX idx_verif_email_type_expires (email, type, expires_at),
  INDEX idx_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_resets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  token VARCHAR(128) NOT NULL UNIQUE,
  app_code VARCHAR(50) NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_resets_email_used (email, used),
  INDEX idx_reset_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  actor_user_id INT NULL,
  target_user_id INT NULL,
  app_id INT NULL,
  action VARCHAR(100) NOT NULL,
  resource_type VARCHAR(64) NOT NULL,
  resource_id VARCHAR(64) NULL,
  details JSON NULL,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_actor (actor_user_id),
  INDEX idx_audit_target (target_user_id),
  INDEX idx_audit_app (app_id),
  INDEX idx_audit_created (created_at DESC),
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (app_id) REFERENCES apps(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS database_backups (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  scope_type ENUM('platform', 'database', 'tables') NOT NULL DEFAULT 'platform',
  databases_json JSON NOT NULL,
  tables_json JSON NULL,
  trigger_type ENUM('manual', 'scheduled') NOT NULL DEFAULT 'manual',
  status ENUM('running', 'completed', 'failed', 'deleted') NOT NULL DEFAULT 'running',
  storage_bucket VARCHAR(128) NOT NULL,
  s3_key VARCHAR(512) NOT NULL,
  filename VARCHAR(255) NOT NULL,
  encryption_alg VARCHAR(32) NOT NULL DEFAULT 'aes-256-gcm',
  uncompressed_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  compressed_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  stored_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  sha256_plaintext CHAR(64) NULL,
  sha256_stored CHAR(64) NULL,
  row_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  table_count INT UNSIGNED NOT NULL DEFAULT 0,
  duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
  error_message VARCHAR(512) NULL,
  notes VARCHAR(255) NULL,
  created_by_user_id INT NULL,
  expires_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  UNIQUE INDEX idx_db_backups_uuid (uuid),
  INDEX idx_db_backups_status_created (status, created_at DESC),
  INDEX idx_db_backups_status_expires (status, expires_at),
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS backup_schedules (
  id INT PRIMARY KEY,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  interval_hours INT UNSIGNED NOT NULL DEFAULT 24,
  run_hour_utc TINYINT UNSIGNED NOT NULL DEFAULT 3,
  retention_days INT UNSIGNED NOT NULL DEFAULT 14,
  max_backups INT UNSIGNED NOT NULL DEFAULT 30,
  scope_type ENUM('platform', 'database') NOT NULL DEFAULT 'platform',
  target_databases_json JSON NULL,
  last_run_at DATETIME NULL,
  next_run_at DATETIME NULL,
  updated_by_user_id INT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (updated_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO backup_schedules (id, is_enabled, interval_hours, run_hour_utc, retention_days, max_backups, scope_type, next_run_at) VALUES
  (1, TRUE, 24, 3, 14, 30, 'platform', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 24 HOUR));

INSERT IGNORE INTO apps (code, slug, name, description, base_url, icon, db_name, is_admin_app, allow_self_registration, is_active) VALUES
  ('board_app_template', 'boardAppTemplate', 'Board App Template', 'Base BoardStack workspace application template.', 'http://localhost:3000', 'home', 'boardstack_app_template', FALSE, TRUE, TRUE),
  ('spriteboard', 'spriteBoard', 'SpriteBoard', 'SpriteBoard interactive pixel canvas platform.', 'http://localhost:3002', 'apps', 'boardstack_spriteboard', FALSE, TRUE, TRUE),
  ('board_app_admin', 'boardAppAdmin', 'Board App Admin', 'Centralized administration console for BoardStack applications.', 'http://localhost:3001', 'shield', NULL, TRUE, FALSE, TRUE);

INSERT IGNORE INTO roles (code, name, description, category, default_scope, can_access_admin, is_default, is_system) VALUES
  ('SUPER_ADMIN', 'Super Admin', 'Acceso excepcional a toda la plataforma.', 'platform', 'global', TRUE, FALSE, TRUE),
  ('PLATFORM_ADMIN', 'Platform Admin', 'Administración general de la plataforma.', 'platform', 'global', TRUE, FALSE, TRUE),
  ('SECURITY_ADMIN', 'Security Admin', 'IAM, MFA, SSO, sesiones, políticas de seguridad.', 'platform', 'global', TRUE, FALSE, TRUE),
  ('IAM_ADMIN', 'IAM Admin', 'Usuarios, grupos, roles, permisos y provisioning.', 'platform', 'global', TRUE, FALSE, TRUE),
  ('COMPLIANCE_ADMIN', 'Compliance Admin', 'Compliance, retención, controles regulatorios.', 'platform', 'global', TRUE, FALSE, TRUE),
  ('AUDITOR', 'Auditor', 'Acceso prácticamente global de solo lectura.', 'platform', 'global', TRUE, FALSE, TRUE),
  ('READ_ONLY_ADMIN', 'Read-Only Admin', 'Administración/diagnóstico de solo lectura.', 'platform', 'global', TRUE, FALSE, TRUE),
  ('SUPPORT_L1', 'Support L1', 'Soporte básico y resolución de incidencias comunes.', 'support', 'both', TRUE, FALSE, TRUE),
  ('SUPPORT_L2', 'Support L2', 'Soporte técnico avanzado.', 'support', 'both', TRUE, FALSE, TRUE),
  ('SUPPORT_L3', 'Support L3', 'Soporte técnico/infraestructura avanzado.', 'support', 'both', TRUE, FALSE, TRUE),
  ('SUPPORT_MANAGER', 'Support Manager', 'Supervisión del equipo de soporte.', 'support', 'both', TRUE, FALSE, TRUE),
  ('CUSTOMER_SUCCESS', 'Customer Success', 'Gestión de clientes, cuentas y adopción.', 'support', 'both', TRUE, FALSE, TRUE),
  ('INCIDENT_MANAGER', 'Incident Manager', 'Coordinación de incidentes críticos.', 'support', 'both', TRUE, FALSE, TRUE),
  ('ENGINEER', 'Engineer', 'Herramientas técnicas y diagnóstico.', 'engineering', 'both', TRUE, FALSE, TRUE),
  ('SENIOR_ENGINEER', 'Senior Engineer', 'Acceso técnico más amplio.', 'engineering', 'both', TRUE, FALSE, TRUE),
  ('DEVOPS', 'DevOps', 'Infraestructura, deployments y servicios.', 'engineering', 'both', TRUE, FALSE, TRUE),
  ('SRE', 'SRE', 'Observabilidad, disponibilidad y operaciones de producción.', 'engineering', 'both', TRUE, FALSE, TRUE),
  ('RELEASE_MANAGER', 'Release Manager', 'Releases y deployments controlados.', 'engineering', 'both', TRUE, FALSE, TRUE),
  ('DATA_ANALYST', 'Data Analyst', 'Analytics y reportes.', 'data', 'both', TRUE, FALSE, TRUE),
  ('DATA_ENGINEER', 'Data Engineer', 'Pipelines y procesamiento de datos.', 'data', 'both', TRUE, FALSE, TRUE),
  ('DATA_ADMIN', 'Data Admin', 'Administración de datasets/recursos de datos.', 'data', 'both', TRUE, FALSE, TRUE),
  ('PRIVACY_ADMIN', 'Privacy Admin', 'Privacidad, solicitudes de datos y políticas.', 'data', 'both', TRUE, FALSE, TRUE),
  ('DATA_AUDITOR', 'Data Auditor', 'Auditoría de acceso y uso de datos.', 'data', 'both', TRUE, FALSE, TRUE),
  ('BILLING_AGENT', 'Billing Agent', 'Consultas y operaciones de billing.', 'finance', 'both', TRUE, FALSE, TRUE),
  ('BILLING_MANAGER', 'Billing Manager', 'Gestión financiera avanzada.', 'finance', 'both', TRUE, FALSE, TRUE),
  ('FINANCE_ADMIN', 'Finance Admin', 'Configuración financiera.', 'finance', 'both', TRUE, FALSE, TRUE),
  ('REFUNDS_ADMIN', 'Refunds Admin', 'Refunds/credits con permisos específicos.', 'finance', 'both', TRUE, FALSE, TRUE),
  ('OPERATIONS_AGENT', 'Operations Agent', 'Operaciones diarias.', 'operations', 'both', TRUE, FALSE, TRUE),
  ('OPERATIONS_MANAGER', 'Operations Manager', 'Supervisión operacional.', 'operations', 'both', TRUE, FALSE, TRUE),
  ('WORKFLOW_ADMIN', 'Workflow Admin', 'Workflows, jobs y procesos.', 'operations', 'both', TRUE, FALSE, TRUE),
  ('SYSTEM_OPERATOR', 'System Operator', 'Operaciones sensibles sobre sistemas.', 'operations', 'both', TRUE, FALSE, TRUE),
  ('HR_MANAGER', 'HR Manager', 'Gestión de recursos humanos, contrataciones y compensación.', 'operations', 'both', TRUE, FALSE, TRUE),
  ('HR_RECRUITER', 'HR Recruiter', 'Reclutamiento y altas de personal.', 'operations', 'both', TRUE, FALSE, TRUE),
  ('USER', 'User', 'Standard platform user.', 'general', 'app', FALSE, TRUE, TRUE);

INSERT IGNORE INTO permissions (code, name, description, category, scope_type) VALUES
  ('app:access', 'Application Access', 'Access standard user application workspace', 'general', 'app'),
  ('profile:view', 'Profile View', 'View own profile and settings', 'general', 'app'),
  ('profile:edit', 'Profile Edit', 'Update own profile and settings', 'general', 'app'),
  ('billing:self', 'Self Billing', 'Manage own subscriptions and invoices', 'general', 'app'),
  ('admin:access', 'Admin Console Access', 'Sign in and access the administration console', 'admin', 'both'),
  ('admin:overview:view', 'Overview Dashboard', 'View platform or app summary dashboard', 'admin', 'both'),
  ('admin:apps:view', 'View Applications', 'Inspect registered applications and enabled pages', 'apps', 'global'),
  ('admin:apps:manage', 'Manage Applications', 'Enable, disable, and configure applications and admin pages', 'apps', 'global'),
  ('admin:users:view', 'View Users', 'Search and view user directory and app memberships', 'users', 'both'),
  ('admin:users:manage', 'Manage Users', 'Suspend, activate, or enroll users into apps', 'users', 'both'),
  ('admin:users:provision', 'Provision Users', 'Create, provision, and onboard staff or user accounts', 'users', 'both'),
  ('admin:roles:view', 'View Roles & Permissions', 'Inspect role catalog and permission matrix', 'roles', 'both'),
  ('admin:roles:assign', 'Assign Roles', 'Assign or revoke user roles globally or per application', 'roles', 'both'),
  ('admin:roles:manage', 'Manage Roles & Permissions', 'Create or update role permission policies', 'roles', 'global'),
  ('security:view', 'View Security Policies', 'Inspect MFA, SSO, and active security posture', 'security', 'global'),
  ('security:manage', 'Manage Security Policies', 'Modify IAM, MFA, SSO, and session policies', 'security', 'global'),
  ('compliance:view', 'View Compliance', 'Inspect compliance controls and retention settings', 'compliance', 'global'),
  ('compliance:manage', 'Manage Compliance', 'Configure regulatory compliance and data retention controls', 'compliance', 'global'),
  ('audit:read', 'Read Audit Logs', 'Inspect administrative and security audit logs', 'audit', 'both'),
  ('support:tickets', 'Support Tickets', 'Resolve common customer inquiries and support tickets', 'support', 'both'),
  ('support:escalate', 'Escalate Support', 'Perform L2/L3 technical troubleshooting and escalations', 'support', 'both'),
  ('support:manage', 'Manage Support Team', 'Supervise support queues, SLAs, and agents', 'support', 'both'),
  ('incidents:manage', 'Manage Incidents', 'Coordinate and resolve critical platform incidents', 'support', 'both'),
  ('engineering:diagnostics', 'Technical Diagnostics', 'Access technical diagnostic tools and telemetry', 'engineering', 'both'),
  ('engineering:deployments', 'Deployments & Services', 'Manage infrastructure, deployments, and services', 'engineering', 'both'),
  ('observability:view', 'Observability & SRE', 'Monitor production availability, SLOs, and logs', 'engineering', 'both'),
  ('releases:manage', 'Manage Releases', 'Coordinate controlled software releases', 'engineering', 'both'),
  ('data:analytics', 'Analytics & Reports', 'View platform analytics and operational reports', 'data', 'both'),
  ('data:pipelines', 'Data Pipelines', 'Inspect and manage data processing pipelines', 'data', 'both'),
  ('data:manage', 'Manage Datasets', 'Administer datasets and data resources', 'data', 'both'),
  ('privacy:requests', 'Privacy Requests', 'Process GDPR/privacy requests and retention policies', 'data', 'both'),
  ('data:audit', 'Audit Data Access', 'Audit data access and usage history', 'data', 'both'),
  ('billing:view', 'View Billing & Subscriptions', 'Inspect subscriptions, purchases, and customer billing', 'finance', 'both'),
  ('billing:manage', 'Manage Billing', 'Manage advanced billing operations and invoices', 'finance', 'both'),
  ('finance:config', 'Finance Configuration', 'Configure pricing, taxes, and financial settings', 'finance', 'both'),
  ('billing:refund', 'Process Refunds', 'Issue refunds and account credits', 'finance', 'both'),
  ('operations:view', 'View Operations', 'Monitor daily operational tasks and queues', 'operations', 'both'),
  ('operations:manage', 'Manage Operations', 'Supervise and execute operational actions', 'operations', 'both'),
  ('workflows:manage', 'Manage Workflows', 'Configure automated workflows, jobs, and processes', 'operations', 'both'),
  ('system:operate', 'System Operations', 'Execute sensitive system-level maintenance operations', 'operations', 'both'),
  ('backups:view', 'View Database Backups', 'Inspect database backup targets, history, and schedule', 'operations', 'global'),
  ('backups:manage', 'Manage Database Backups', 'Create, verify, download, delete backups and configure retention schedule', 'operations', 'global'),
  ('hr:view', 'HR Recruitment', 'Manage recruitment pipelines and candidate onboarding', 'hr', 'global'),
  ('hr:manage', 'HR Management', 'Manage human resources, hiring, and compensation', 'hr', 'global');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code = 'SUPER_ADMIN';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'USER'
  AND p.code IN ('app:access', 'profile:view', 'profile:edit', 'billing:self');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'PLATFORM_ADMIN'
  AND p.code IN (
    'admin:access', 'admin:overview:view', 'admin:apps:view', 'admin:apps:manage',
    'admin:users:view', 'admin:users:manage', 'admin:users:provision',
    'admin:roles:view', 'admin:roles:assign', 'audit:read',
    'billing:view', 'operations:view', 'operations:manage', 'data:analytics',
    'backups:view', 'backups:manage'
  );

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SECURITY_ADMIN'
  AND p.code IN (
    'admin:access', 'admin:overview:view', 'admin:users:view', 'admin:users:manage',
    'admin:roles:view', 'admin:roles:assign', 'security:view', 'security:manage', 'audit:read'
  );

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'IAM_ADMIN'
  AND p.code IN (
    'admin:access', 'admin:overview:view', 'admin:apps:view',
    'admin:users:view', 'admin:users:manage', 'admin:users:provision',
    'admin:roles:view', 'admin:roles:assign', 'admin:roles:manage', 'audit:read'
  );

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'COMPLIANCE_ADMIN'
  AND p.code IN (
    'admin:access', 'admin:overview:view', 'admin:apps:view', 'admin:users:view',
    'admin:roles:view', 'compliance:view', 'compliance:manage', 'privacy:requests', 'audit:read', 'data:audit', 'backups:view'
  );

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'AUDITOR'
  AND p.code IN (
    'admin:access', 'admin:overview:view', 'admin:apps:view', 'admin:users:view',
    'admin:roles:view', 'security:view', 'compliance:view', 'audit:read',
    'billing:view', 'data:analytics', 'data:audit', 'observability:view', 'operations:view', 'backups:view'
  );

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'READ_ONLY_ADMIN'
  AND p.code IN (
    'admin:access', 'admin:overview:view', 'admin:apps:view', 'admin:users:view',
    'admin:roles:view', 'audit:read', 'billing:view', 'engineering:diagnostics', 'observability:view', 'operations:view'
  );

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SUPPORT_L1'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'support:tickets', 'billing:view');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SUPPORT_L2'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'support:tickets', 'support:escalate', 'billing:view', 'engineering:diagnostics');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SUPPORT_L3'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'support:tickets', 'support:escalate', 'engineering:diagnostics', 'observability:view', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SUPPORT_MANAGER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'admin:users:manage', 'support:tickets', 'support:escalate', 'support:manage', 'billing:view', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'CUSTOMER_SUCCESS'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'support:tickets', 'billing:view', 'data:analytics');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'INCIDENT_MANAGER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'support:escalate', 'incidents:manage', 'observability:view', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'ENGINEER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'engineering:diagnostics', 'observability:view');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SENIOR_ENGINEER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'engineering:diagnostics', 'observability:view', 'releases:manage', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'DEVOPS'
  AND p.code IN ('admin:access', 'admin:overview:view', 'engineering:diagnostics', 'engineering:deployments', 'observability:view', 'system:operate', 'audit:read', 'backups:view', 'backups:manage');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SRE'
  AND p.code IN ('admin:access', 'admin:overview:view', 'engineering:diagnostics', 'observability:view', 'incidents:manage', 'system:operate', 'audit:read', 'backups:view', 'backups:manage');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'RELEASE_MANAGER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'engineering:deployments', 'releases:manage', 'observability:view', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'DATA_ANALYST'
  AND p.code IN ('admin:access', 'admin:overview:view', 'data:analytics', 'billing:view');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'DATA_ENGINEER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'data:analytics', 'data:pipelines', 'engineering:diagnostics');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'DATA_ADMIN'
  AND p.code IN ('admin:access', 'admin:overview:view', 'data:analytics', 'data:pipelines', 'data:manage', 'data:audit', 'audit:read', 'backups:view', 'backups:manage');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'PRIVACY_ADMIN'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'privacy:requests', 'compliance:view', 'data:audit', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'DATA_AUDITOR'
  AND p.code IN ('admin:access', 'admin:overview:view', 'data:analytics', 'data:audit', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'BILLING_AGENT'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'billing:view');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'BILLING_MANAGER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'billing:view', 'billing:manage', 'billing:refund', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'FINANCE_ADMIN'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'billing:view', 'billing:manage', 'finance:config', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'REFUNDS_ADMIN'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'billing:view', 'billing:refund', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'OPERATIONS_AGENT'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'operations:view', 'operations:manage');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'OPERATIONS_MANAGER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'admin:users:manage', 'operations:view', 'operations:manage', 'workflows:manage', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'WORKFLOW_ADMIN'
  AND p.code IN ('admin:access', 'admin:overview:view', 'operations:view', 'operations:manage', 'workflows:manage');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SYSTEM_OPERATOR'
  AND p.code IN ('admin:access', 'admin:overview:view', 'operations:view', 'operations:manage', 'system:operate', 'audit:read', 'backups:view', 'backups:manage');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'HR_MANAGER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'admin:users:provision', 'hr:view', 'hr:manage', 'audit:read');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'HR_RECRUITER'
  AND p.code IN ('admin:access', 'admin:overview:view', 'admin:users:view', 'admin:users:provision', 'hr:view');

INSERT IGNORE INTO app_admin_pages (app_id, module_key, label_key, icon, route_path, required_permission, sort_order, is_enabled) VALUES
  (NULL, 'overview', 'seo.home_title', 'dashboard', '/', 'admin:overview:view', 1, TRUE),
  (NULL, 'users', 'seo.users_title', 'groups', '/users', 'admin:users:view', 2, TRUE),
  (NULL, 'roles', 'seo.roles_title', 'shield', '/roles', 'admin:roles:view', 3, TRUE),
  (NULL, 'audit', 'seo.audit_title', 'description', '/audit', 'audit:read', 4, TRUE),
  (NULL, 'backups', 'seo.backups_title', 'cloud_upload', '/backups', 'backups:view', 5, TRUE);

INSERT IGNORE INTO app_admin_pages (app_id, module_key, label_key, icon, route_path, required_permission, sort_order, is_enabled)
SELECT a.id, 'canvases', 'seo.canvases_title', 'grid_view', '/canvases', 'admin:overview:view', 1, TRUE
FROM apps a WHERE a.code = 'spriteboard';

INSERT IGNORE INTO app_admin_pages (app_id, module_key, label_key, icon, route_path, required_permission, sort_order, is_enabled)
SELECT a.id, 'designs', 'seo.designs_title', 'photo_library', '/designs', 'admin:overview:view', 2, TRUE
FROM apps a WHERE a.code = 'spriteboard';

CREATE DATABASE IF NOT EXISTS boardstack_app_template CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE boardstack_app_template;

CREATE TABLE IF NOT EXISTS user_app_profiles (
  user_id INT PRIMARY KEY,
  subscription_tier VARCHAR(20) NOT NULL DEFAULT 'free',
  subscription_status VARCHAR(50) NOT NULL DEFAULT 'inactive',
  subscription_period_end DATETIME NULL,
  stripe_customer_id VARCHAR(255) NULL,
  stripe_subscription_id VARCHAR(255) NULL,
  storage_used_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  storage_limit_bytes BIGINT UNSIGNED NOT NULL DEFAULT 5368709120,
  ai_tokens_balance INT UNSIGNED NOT NULL DEFAULT 100,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_uap_tier_status (subscription_tier, subscription_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  plan_id VARCHAR(50) NOT NULL,
  billing_type VARCHAR(50) NOT NULL,
  billing_period VARCHAR(50) NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  currency VARCHAR(10) DEFAULT 'USD',
  status VARCHAR(50) NOT NULL DEFAULT 'active',
  stripe_customer_id VARCHAR(255) NULL,
  stripe_subscription_id VARCHAR(255) NULL,
  stripe_payment_intent_id VARCHAR(255) NULL,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  current_period_start DATETIME NOT NULL,
  current_period_end DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_sub_user_id (user_id),
  INDEX idx_sub_status (status),
  INDEX idx_sub_user_status (user_id, status),
  INDEX idx_sub_payment_intent (stripe_payment_intent_id),
  INDEX idx_sub_subscription_id (stripe_subscription_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  plan_id VARCHAR(50) NOT NULL,
  billing_type VARCHAR(50) NOT NULL DEFAULT 'recurring',
  billing_period VARCHAR(50) NOT NULL,
  amount_total DECIMAL(10, 2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'USD',
  status VARCHAR(50) NOT NULL DEFAULT 'completed',
  stripe_session_id VARCHAR(255) NULL,
  stripe_payment_intent_id VARCHAR(255) NULL,
  stripe_subscription_id VARCHAR(255) NULL,
  stripe_customer_id VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE INDEX idx_purchases_intent (stripe_payment_intent_id),
  INDEX idx_purchases_user (user_id),
  INDEX idx_purchases_user_date (user_id, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE DATABASE IF NOT EXISTS boardstack_spriteboard CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE boardstack_spriteboard;

CREATE TABLE IF NOT EXISTS user_app_profiles (
  user_id INT PRIMARY KEY,
  subscription_tier VARCHAR(20) NOT NULL DEFAULT 'free',
  subscription_status VARCHAR(50) NOT NULL DEFAULT 'inactive',
  subscription_period_end DATETIME NULL,
  stripe_customer_id VARCHAR(255) NULL,
  stripe_subscription_id VARCHAR(255) NULL,
  storage_used_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  storage_limit_bytes BIGINT UNSIGNED NOT NULL DEFAULT 5368709120,
  ai_tokens_balance INT UNSIGNED NOT NULL DEFAULT 100,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_uap_tier_status (subscription_tier, subscription_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  plan_id VARCHAR(50) NOT NULL,
  billing_type VARCHAR(50) NOT NULL,
  billing_period VARCHAR(50) NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  currency VARCHAR(10) DEFAULT 'USD',
  status VARCHAR(50) NOT NULL DEFAULT 'active',
  stripe_customer_id VARCHAR(255) NULL,
  stripe_subscription_id VARCHAR(255) NULL,
  stripe_payment_intent_id VARCHAR(255) NULL,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  current_period_start DATETIME NOT NULL,
  current_period_end DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_sub_user_id (user_id),
  INDEX idx_sub_status (status),
  INDEX idx_sub_user_status (user_id, status),
  INDEX idx_sub_payment_intent (stripe_payment_intent_id),
  INDEX idx_sub_subscription_id (stripe_subscription_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  plan_id VARCHAR(50) NOT NULL,
  billing_type VARCHAR(50) NOT NULL DEFAULT 'recurring',
  billing_period VARCHAR(50) NOT NULL,
  amount_total DECIMAL(10, 2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'USD',
  status VARCHAR(50) NOT NULL DEFAULT 'completed',
  stripe_session_id VARCHAR(255) NULL,
  stripe_payment_intent_id VARCHAR(255) NULL,
  stripe_subscription_id VARCHAR(255) NULL,
  stripe_customer_id VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE INDEX idx_purchases_intent (stripe_payment_intent_id),
  INDEX idx_purchases_user (user_id),
  INDEX idx_purchases_user_date (user_id, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_donations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  donor_name VARCHAR(120) NULL,
  donor_email VARCHAR(255) NULL,
  amount_cents INT UNSIGNED NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'USD',
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  stripe_payment_intent_id VARCHAR(255) NOT NULL,
  stripe_charge_id VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE INDEX idx_support_donations_intent (stripe_payment_intent_id),
  INDEX idx_support_donations_user (user_id),
  INDEX idx_support_donations_status_date (status, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  canvas_type VARCHAR(24) NOT NULL DEFAULT 'logo',
  name VARCHAR(120) NOT NULL,
  description TEXT NULL,
  translations_json JSON NULL,
  width INT UNSIGNED NOT NULL DEFAULT 100,
  height INT UNSIGNED NOT NULL DEFAULT 100,
  background_color VARCHAR(16) NOT NULL DEFAULT '#FFFFFF',
  price_per_pixel_cents INT UNSIGNED NOT NULL DEFAULT 50,
  place_palette_json JSON NULL,
  secret_image_s3_key VARCHAR(512) NULL,
  secret_rgb_s3_key VARCHAR(512) NULL,
  placed_pixels_count INT UNSIGNED NOT NULL DEFAULT 0,
  owner_user_id INT NULL,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  closed_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE INDEX idx_canvases_uuid (uuid),
  INDEX idx_canvases_public_active (is_public, is_active, created_at DESC),
  INDEX idx_canvases_owner (owner_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvas_placements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  canvas_id INT NOT NULL,
  user_id INT NULL,
  author_name VARCHAR(60) NULL,
  is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
  country_code VARCHAR(8) NULL,
  title TEXT NULL,
  link_url VARCHAR(512) NULL,
  original_filename VARCHAR(255) NOT NULL,
  mime_type VARCHAR(64) NOT NULL,
  s3_key VARCHAR(512) NOT NULL,
  s3_url VARCHAR(1024) NOT NULL,
  file_size_bytes INT UNSIGNED NOT NULL,
  x INT UNSIGNED NOT NULL,
  y INT UNSIGNED NOT NULL,
  width INT UNSIGNED NOT NULL,
  height INT UNSIGNED NOT NULL,
  pixel_count INT UNSIGNED NOT NULL,
  price_per_pixel_cents INT UNSIGNED NOT NULL,
  subtotal_cents INT UNSIGNED NOT NULL DEFAULT 0,
  discount_percent TINYINT UNSIGNED NOT NULL DEFAULT 0,
  amount_cents INT UNSIGNED NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'USD',
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  hidden_at DATETIME NULL,
  hidden_reason VARCHAR(255) NULL,
  hidden_by_user_id INT NULL,
  hover_count INT UNSIGNED NOT NULL DEFAULT 0,
  click_count INT UNSIGNED NOT NULL DEFAULT 0,
  redirect_count INT UNSIGNED NOT NULL DEFAULT 0,
  likes_count INT UNSIGNED NOT NULL DEFAULT 0,
  dislikes_count INT UNSIGNED NOT NULL DEFAULT 0,
  stripe_payment_intent_id VARCHAR(255) NULL,
  pixels_json LONGTEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  reserved_until DATETIME NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE INDEX idx_canvas_placements_uuid (uuid),
  UNIQUE INDEX idx_canvas_placements_intent (stripe_payment_intent_id),
  INDEX idx_canvas_placements_canvas_status (canvas_id, status, created_at DESC),
  INDEX idx_canvas_placements_canvas_hidden (canvas_id, status, is_hidden),
  INDEX idx_canvas_placements_user (user_id),
  INDEX idx_canvas_placements_reserved (canvas_id, status, reserved_until),
  CONSTRAINT fk_canvas_placements_canvas FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvas_pixels (
  canvas_id INT NOT NULL,
  x INT UNSIGNED NOT NULL,
  y INT UNSIGNED NOT NULL,
  color CHAR(7) NOT NULL DEFAULT '#000000',
  user_id INT NULL,
  placement_id INT NULL,
  seq BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (canvas_id, x, y),
  INDEX idx_canvas_pixels_canvas (canvas_id),
  INDEX idx_canvas_pixels_placement (placement_id),
  CONSTRAINT fk_canvas_pixels_canvas FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE,
  CONSTRAINT fk_canvas_pixels_placement FOREIGN KEY (placement_id) REFERENCES canvas_placements(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvas_placement_votes (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  placement_id INT NOT NULL,
  user_id INT NOT NULL,
  vote TINYINT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE INDEX idx_placement_vote_unique (placement_id, user_id),
  INDEX idx_placement_vote_user (user_id),
  CONSTRAINT fk_placement_votes_placement FOREIGN KEY (placement_id) REFERENCES canvas_placements(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS placement_reports (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  placement_id INT NOT NULL,
  canvas_id INT NOT NULL,
  reporter_user_id INT NULL,
  reporter_ip_hash CHAR(64) NULL,
  reason VARCHAR(48) NOT NULL,
  details TEXT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  reviewed_by_user_id INT NULL,
  reviewed_at DATETIME NULL,
  resolution_note VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE INDEX idx_placement_reports_uuid (uuid),
  INDEX idx_placement_reports_placement_status (placement_id, status, created_at DESC),
  INDEX idx_placement_reports_canvas_status (canvas_id, status, created_at DESC),
  INDEX idx_placement_reports_reporter (placement_id, reporter_user_id),
  INDEX idx_placement_reports_ip (placement_id, reporter_ip_hash),
  CONSTRAINT fk_placement_reports_placement FOREIGN KEY (placement_id) REFERENCES canvas_placements(id) ON DELETE CASCADE,
  CONSTRAINT fk_placement_reports_canvas FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS moderation_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  canvas_id INT NULL,
  content_hash CHAR(64) NOT NULL,
  scope VARCHAR(32) NOT NULL,
  decision VARCHAR(24) NOT NULL,
  category VARCHAR(48) NOT NULL DEFAULT 'none',
  confidence DECIMAL(4, 3) NOT NULL DEFAULT 0.000,
  reason_code VARCHAR(64) NULL,
  title_snapshot VARCHAR(120) NULL,
  link_url_snapshot VARCHAR(512) NULL,
  ip_address VARCHAR(64) NULL,
  model_name VARCHAR(64) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_mod_hash_decision (content_hash, decision, created_at DESC),
  INDEX idx_mod_user_created (user_id, created_at DESC),
  INDEX idx_mod_decision_created (decision, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
