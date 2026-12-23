/**
 * Names the browser behind a request, for a person telling their devices apart. Used by push notifications
 * (controllers/pushController.ts) and the admin sign-in alert (controllers/authController.ts).
 */

/** "Chrome on Android"; nothing else is kept from the User-Agent. A browser can claim to be another: a hint, not proof. */
export function deviceLabel(agent = '') {
  const browser = /Edg(?:e|A|iOS)?\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /SamsungBrowser\//.test(agent) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(agent) ? 'Firefox' : /Chrome\/|CriOS\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser';
  const system = /Android/.test(agent) ? 'Android' : /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Windows/.test(agent) ? 'Windows'
    : /Mac OS X|Macintosh/.test(agent) ? 'Mac' : /CrOS/.test(agent) ? 'ChromeOS' : /Linux/.test(agent) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}
