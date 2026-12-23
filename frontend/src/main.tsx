// Keep the application (including import-time auth effects) behind this boundary.
// Vite replaces this value at build time; only the exact string enables it.
if (import.meta.env.VITE_MAINTENANCE_MODE === 'true') {
  void import('./maintenance.ts');
} else {
  void import('./bootstrap.tsx');
  void import('./preloadScreen.ts');
}
