export function getAppLaunchUrl() {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    const isStandaloneLanding =
      host === 'github.io' ||
      host.endsWith('.github.io') ||
      import.meta.env.VITE_APP_MODE === 'landing' ||
      Boolean(import.meta.env.BASE_URL && import.meta.env.BASE_URL !== '/');

    if (!isStandaloneLanding) {
      return '/login';
    }
  }
  return 'https://stockflowth.online';
}

export default getAppLaunchUrl;
