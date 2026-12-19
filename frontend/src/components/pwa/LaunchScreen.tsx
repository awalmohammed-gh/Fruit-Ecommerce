/**
 * LaunchScreen: hands over from the installed app's launch screen (in index.html) to the app once the first page is
 * on screen. Module: components/pwa; rendered once at the top of App. Renders nothing.
 */
import { useEffect } from "react";
import { finishLaunchScreen } from "../../pwa/launchScreen";

/**
 * Hands over from the installed app's launch screen (index.html) to the app: rendered once at the top of App, so
 * its first effect runs as soon as the first page is on screen, without waiting for any data.
 */
export default function LaunchScreen() {
  useEffect(() => { finishLaunchScreen(); }, []);
  return null;
}
