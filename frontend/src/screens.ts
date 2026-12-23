// Carregamento separado das duas áreas do site.
export const loadAdminPanel = () => import("./features/admin/AdminPanel").then((module) => ({default: module.AdminPanel}));
export const loadPublicSite = () => import("./features/public/PublicSite").then((module) => ({default: module.PublicSite}));
