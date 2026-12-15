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
  theme VARCHAR(20) NOT NULL DEFAULT 'system',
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

INSERT IGNORE INTO apps (code, slug, name, description, base_url, icon, db_name, is_admin_app, allow_self_registration, is_active) VALUES
  ('board_app_template', 'boardAppTemplate', 'Board App Template', 'Base BoardStack workspace application template.', 'http://localhost:3000', 'home', 'boardstack_app_template', FALSE, TRUE, TRUE),
  ('board_app_admin', 'boardAppAdmin', 'Board App Admin', 'Centralized administration console for BoardStack applications.', 'http://localhost:3001', 'shield', NULL, TRUE, FALSE, TRUE),
  ('spriteboard', 'spriteboard', 'Spriteboard', 'Spriteboard workspace application.', 'http://localhost:3002', 'home', 'boardstack_spriteboard', FALSE, TRUE, TRUE);

INSERT IGNORE INTO app_admin_pages (app_id, module_key, label_key, icon, route_path, required_permission, sort_order, is_enabled)
SELECT id, 'canvases', 'admin.pages.canvases', 'grid_view', '/canvases', 'admin:overview:view', 10, TRUE
FROM apps
WHERE code = 'spriteboard';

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
  coins_balance BIGINT UNSIGNED NOT NULL DEFAULT 0,
  bonus_pixel_batch INT UNSIGNED NOT NULL DEFAULT 0,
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

CREATE TABLE IF NOT EXISTS coin_transactions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  delta BIGINT NOT NULL,
  balance_after BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(64) NOT NULL,
  package_id VARCHAR(50) NULL,
  stripe_payment_intent_id VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ct_payment_intent (stripe_payment_intent_id),
  INDEX idx_ct_user_created (user_id, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid VARCHAR(36) NOT NULL UNIQUE,
  slug VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  pixel_batch_limit INT UNSIGNED NOT NULL DEFAULT 10,
  pixel_recharge_seconds INT UNSIGNED NOT NULL DEFAULT 10,
  status ENUM('draft', 'scheduled', 'active', 'ended', 'archived') NOT NULL DEFAULT 'draft',
  active_slot TINYINT GENERATED ALWAYS AS (CASE WHEN status = 'active' THEN 1 ELSE NULL END) STORED,
  is_read_only BOOLEAN NOT NULL DEFAULT FALSE,
  starts_at DATETIME NULL,
  activated_at DATETIME NULL,
  ended_at DATETIME NULL,
  created_by INT NULL,
  updated_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_canvases_single_active (active_slot),
  INDEX idx_canvases_status_dates (status, starts_at),
  INDEX idx_canvases_created (created_at DESC),
  CONSTRAINT chk_canvases_batch CHECK (pixel_batch_limit > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvas_palette_colors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  canvas_id INT NOT NULL,
  color_index TINYINT UNSIGNED NOT NULL,
  hex_color CHAR(7) NOT NULL,
  name VARCHAR(60) NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  pack_id VARCHAR(64) NULL DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_cpc_canvas_index (canvas_id, color_index),
  UNIQUE KEY uq_cpc_canvas_hex (canvas_id, hex_color),
  INDEX idx_cpc_canvas_order (canvas_id, is_enabled, sort_order),
  CONSTRAINT chk_cpc_hex CHECK (REGEXP_LIKE(hex_color, '^#[0-9A-Fa-f]{6}$')),
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvas_pixels (
  canvas_id INT NOT NULL,
  x INT NOT NULL,
  y INT NOT NULL,
  color_index TINYINT UNSIGNED NOT NULL,
  custom_hex CHAR(7) NULL DEFAULT NULL,
  updated_by INT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (canvas_id, x, y),
  INDEX idx_cp_canvas_updated (canvas_id, updated_at),
  INDEX idx_cp_user (updated_by),
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvas_pixel_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  canvas_id INT NOT NULL,
  x INT NOT NULL,
  y INT NOT NULL,
  color_index TINYINT UNSIGNED NOT NULL,
  custom_hex CHAR(7) NULL DEFAULT NULL,
  user_id INT NULL,
  placed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_cph_canvas_time (canvas_id, placed_at),
  INDEX idx_cph_canvas_coord (canvas_id, x, y, placed_at DESC),
  INDEX idx_cph_user_time (user_id, placed_at DESC),
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvas_participants (
  canvas_id INT NOT NULL,
  user_id INT NOT NULL,
  available_pixels INT UNSIGNED NOT NULL DEFAULT 0,
  last_recharge_at TIMESTAMP(3) NULL,
  pixels_placed_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  blocked_reason VARCHAR(255) NULL,
  blocked_until DATETIME NULL,
  first_placed_at TIMESTAMP NULL,
  last_placed_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (canvas_id, user_id),
  INDEX idx_cpart_leaderboard (canvas_id, pixels_placed_count DESC),
  INDEX idx_cpart_blocked (canvas_id, is_blocked, blocked_until),
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvas_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  canvas_id INT NOT NULL,
  actor_user_id INT NULL,
  event_type ENUM('created', 'activated', 'deactivated', 'read_only_enabled', 'read_only_disabled', 'palette_updated', 'config_updated', 'ended', 'archived') NOT NULL,
  previous_state JSON NULL,
  next_state JSON NULL,
  reason VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ce_canvas_created (canvas_id, created_at DESC),
  INDEX idx_ce_event_type (event_type, created_at DESC),
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS alliances (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL UNIQUE,
  canvas_id INT NOT NULL,
  name VARCHAR(40) NOT NULL,
  name_normalized VARCHAR(40) NOT NULL,
  avatar_url VARCHAR(512) NULL,
  avatar_s3_key VARCHAR(255) NULL,
  banner_url VARCHAR(512) NULL,
  banner_s3_key VARCHAR(255) NULL,
  leader_user_id INT NOT NULL,
  hq_x INT NULL,
  hq_y INT NULL,
  hq_width INT NOT NULL DEFAULT 2000,
  hq_height INT NOT NULL DEFAULT 2000,
  hq_set_at TIMESTAMP NULL,
  max_members INT NOT NULL DEFAULT 10000,
  member_count INT UNSIGNED NOT NULL DEFAULT 1,
  total_pixels_placed BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_alliance_canvas_name (canvas_id, name_normalized),
  INDEX idx_alliances_canvas_pixels (canvas_id, total_pixels_placed DESC, id ASC),
  INDEX idx_alliances_canvas_members (canvas_id, member_count DESC, id ASC),
  INDEX idx_alliances_canvas_hq (canvas_id, hq_x, hq_y),
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS alliance_members (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  alliance_id INT NOT NULL,
  canvas_id INT NOT NULL,
  user_id INT NOT NULL,
  role ENUM('leader', 'admin', 'moderator', 'member') NOT NULL DEFAULT 'member',
  pixels_placed_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_alliance_member_canvas_user (canvas_id, user_id),
  INDEX idx_am_alliance_role (alliance_id, role, joined_at ASC),
  INDEX idx_am_alliance_pixels (alliance_id, pixels_placed_count DESC, user_id ASC),
  FOREIGN KEY (alliance_id) REFERENCES alliances(id) ON DELETE CASCADE,
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS alliance_bans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  alliance_id INT NOT NULL,
  canvas_id INT NOT NULL,
  user_id INT NOT NULL,
  banned_by_user_id INT NOT NULL,
  reason VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_alliance_ban (alliance_id, user_id),
  INDEX idx_ab_canvas_user (canvas_id, user_id),
  FOREIGN KEY (alliance_id) REFERENCES alliances(id) ON DELETE CASCADE,
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS canvas_stamps (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL UNIQUE,
  canvas_id INT NOT NULL,
  user_id INT NOT NULL,
  x INT NOT NULL,
  y INT NOT NULL,
  width SMALLINT UNSIGNED NOT NULL,
  height SMALLINT UNSIGNED NOT NULL,
  visible_pixels INT UNSIGNED NOT NULL,
  coin_cost INT UNSIGNED NOT NULL,
  image_s3_key VARCHAR(255) NOT NULL,
  image_url VARCHAR(512) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_cs_canvas_created (canvas_id, created_at DESC),
  INDEX idx_cs_user_created (user_id, created_at DESC),
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  uuid VARCHAR(36) NOT NULL UNIQUE,
  canvas_id INT NOT NULL,
  channel ENUM('global', 'alliance') NOT NULL,
  alliance_id INT NULL,
  user_id INT NOT NULL,
  username VARCHAR(60) NOT NULL,
  alliance_role ENUM('leader', 'admin', 'moderator', 'member') NULL,
  content VARCHAR(300) NOT NULL,
  attachment_json JSON NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_chat_global_recent (canvas_id, channel, is_deleted, id DESC),
  INDEX idx_chat_alliance_recent (canvas_id, alliance_id, is_deleted, id DESC),
  CONSTRAINT fk_chat_canvas FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_alliance FOREIGN KEY (alliance_id) REFERENCES alliances(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_unlocked_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  item_id VARCHAR(64) NOT NULL,
  item_type VARCHAR(32) NOT NULL DEFAULT 'color_pack',
  coin_cost INT UNSIGNED NOT NULL DEFAULT 0,
  unlocked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_unlocked_item (user_id, item_id),
  INDEX idx_uui_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_gadgets (
  user_id INT NOT NULL,
  gadget_id VARCHAR(40) NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, gadget_id),
  INDEX idx_ug_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS alliance_hq_shields (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  canvas_id INT NOT NULL,
  alliance_id INT NOT NULL,
  activated_by_user_id INT NOT NULL,
  coin_cost INT UNSIGNED NOT NULL DEFAULT 800,
  starts_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ahs_canvas_expires (canvas_id, expires_at),
  INDEX idx_ahs_alliance_expires (alliance_id, expires_at),
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE,
  FOREIGN KEY (alliance_id) REFERENCES alliances(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS gadget_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  canvas_id INT NOT NULL,
  user_id INT NOT NULL,
  gadget_id VARCHAR(40) NOT NULL,
  x INT NOT NULL,
  y INT NOT NULL,
  orientation VARCHAR(16) NULL DEFAULT NULL,
  destroyed_pixels INT UNSIGNED NOT NULL DEFAULT 0,
  blocked_pixels INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_ge_user_gadget_time (user_id, gadget_id, created_at DESC),
  INDEX idx_ge_canvas_time (canvas_id, created_at DESC),
  FOREIGN KEY (canvas_id) REFERENCES canvases(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO canvases (uuid, slug, name, pixel_batch_limit, pixel_recharge_seconds, status, is_read_only, activated_at) VALUES
  ('11111111-1111-4111-8111-111111111101', 'main', 'Spriteboard Canvas', 10, 10, 'active', FALSE, CURRENT_TIMESTAMP);

INSERT IGNORE INTO canvas_palette_colors (canvas_id, color_index, hex_color, name, sort_order, is_enabled, pack_id)
SELECT c.id, p.color_index, p.hex_color, p.name, p.sort_order, TRUE, p.pack_id
FROM canvases c
JOIN (
  SELECT 0 AS color_index, '#FFFFFF' AS hex_color, 'White' AS name, 0 AS sort_order, NULL AS pack_id UNION ALL
  SELECT 1, '#D4D7D9', 'Light Gray', 1, NULL UNION ALL
  SELECT 2, '#898D90', 'Gray', 2, NULL UNION ALL
  SELECT 3, '#000000', 'Black', 3, NULL UNION ALL
  SELECT 4, '#FF99AA', 'Light Pink', 4, NULL UNION ALL
  SELECT 5, '#FF4500', 'Red', 5, NULL UNION ALL
  SELECT 6, '#FFA800', 'Orange', 6, NULL UNION ALL
  SELECT 7, '#9C6926', 'Brown', 7, NULL UNION ALL
  SELECT 8, '#FFD635', 'Yellow', 8, NULL UNION ALL
  SELECT 9, '#7EED56', 'Light Green', 9, NULL UNION ALL
  SELECT 10, '#00A368', 'Dark Green', 10, NULL UNION ALL
  SELECT 11, '#51E9F4', 'Light Blue', 11, NULL UNION ALL
  SELECT 12, '#3690EA', 'Blue', 12, NULL UNION ALL
  SELECT 13, '#2450A4', 'Dark Blue', 13, NULL UNION ALL
  SELECT 14, '#B44AC0', 'Purple', 14, NULL UNION ALL
  SELECT 15, '#811E9F', 'Dark Purple', 15, NULL UNION ALL
  SELECT 16, '#6D001A', 'Burgundy', 16, 'palette_expanded_16' UNION ALL
  SELECT 17, '#BE0039', 'Dark Red', 17, 'palette_expanded_16' UNION ALL
  SELECT 18, '#FFF8B8', 'Pale Yellow', 18, 'palette_expanded_16' UNION ALL
  SELECT 19, '#00CC78', 'Green', 19, 'palette_expanded_16' UNION ALL
  SELECT 20, '#00756F', 'Dark Teal', 20, 'palette_expanded_16' UNION ALL
  SELECT 21, '#009EAA', 'Teal', 21, 'palette_expanded_16' UNION ALL
  SELECT 22, '#00CCC0', 'Light Teal', 22, 'palette_expanded_16' UNION ALL
  SELECT 23, '#493AC1', 'Indigo', 23, 'palette_expanded_16' UNION ALL
  SELECT 24, '#6A5CFF', 'Periwinkle', 24, 'palette_expanded_16' UNION ALL
  SELECT 25, '#94B3FF', 'Lavender', 25, 'palette_expanded_16' UNION ALL
  SELECT 26, '#E4ABFF', 'Pale Purple', 26, 'palette_expanded_16' UNION ALL
  SELECT 27, '#DE107F', 'Magenta', 27, 'palette_expanded_16' UNION ALL
  SELECT 28, '#FF3881', 'Pink', 28, 'palette_expanded_16' UNION ALL
  SELECT 29, '#6D482F', 'Dark Brown', 29, 'palette_expanded_16' UNION ALL
  SELECT 30, '#FFB470', 'Beige', 30, 'palette_expanded_16' UNION ALL
  SELECT 31, '#515252', 'Dark Gray', 31, 'palette_expanded_16'
) p
WHERE c.slug = 'main';
