USE boardstack_central;

ALTER TABLE apps DROP INDEX idx_apps_code;
ALTER TABLE user_apps DROP INDEX idx_user_apps_user;
ALTER TABLE roles DROP INDEX idx_roles_code;
ALTER TABLE permissions DROP INDEX idx_permission_code;
ALTER TABLE role_permissions DROP INDEX idx_rp_role;
ALTER TABLE user_roles DROP INDEX idx_ur_user;
ALTER TABLE verification_codes DROP INDEX idx_email_type;
ALTER TABLE password_resets
  DROP INDEX idx_reset_email,
  ADD INDEX idx_resets_expires (expires_at),
  ADD INDEX idx_resets_used_expires (used, expires_at);

USE boardstack_app_template;

ALTER TABLE user_app_profiles
  ADD INDEX idx_uap_stripe_customer (stripe_customer_id),
  ADD INDEX idx_uap_stripe_sub (stripe_subscription_id);

ALTER TABLE subscriptions DROP INDEX idx_sub_user_id;

ALTER TABLE purchases
  DROP INDEX idx_purchases_user,
  ADD INDEX idx_purchases_session (stripe_session_id),
  ADD INDEX idx_purchases_subscription (stripe_subscription_id);
