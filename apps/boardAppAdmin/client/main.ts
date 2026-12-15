import { initImageLoader } from './services/image-loader.service.js';
import { initTooltips } from './services/tooltip.service.js';
import { layoutNav } from './components/layout-nav.component.js';
import { renderIcons } from './services/icon.service.js';

function bootstrapAdminClient(): void {
  initImageLoader();
  renderIcons(document);
  initTooltips();
  layoutNav.init();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapAdminClient);
} else {
  bootstrapAdminClient();
}
