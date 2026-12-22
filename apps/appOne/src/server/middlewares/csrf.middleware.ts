import { createCsrfMiddleware } from '@boardstack/shared/server';

const csrfProtectionMiddleware = createCsrfMiddleware();

export {
  csrfProtectionMiddleware
};
