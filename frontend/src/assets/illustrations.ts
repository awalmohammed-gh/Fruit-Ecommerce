/**
 * The drawings on the sign-in, sign-up and not-found pages. Module: shared assets.
 * WebP copies (400, 800 and 1200px wide, 14-58 KB) of the owner's 2000px PNG files, trimmed to the drawing, with a
 * transparent background. Spread one on an <img> with `sizes` and `alt`.
 */
import signIn400 from "./optimized/auth-sign-in-400.webp";
import signIn800 from "./optimized/auth-sign-in-800.webp";
import signIn1200 from "./optimized/auth-sign-in-1200.webp";
import signUp400 from "./optimized/auth-sign-up-400.webp";
import signUp800 from "./optimized/auth-sign-up-800.webp";
import signUp1200 from "./optimized/auth-sign-up-1200.webp";
import notFound400 from "./optimized/not-found-400.webp";
import notFound800 from "./optimized/not-found-800.webp";
import notFound1200 from "./optimized/not-found-1200.webp";

export interface Illustration { src: string; srcSet: string; width: number; height: number }

const picture = (small: string, medium: string, large: string, height: number): Illustration =>
  ({ src: medium, srcSet: `${small} 400w, ${medium} 800w, ${large} 1200w`, width: 1200, height });

export const signInPicture = picture(signIn400, signIn800, signIn1200, 1164);
export const signUpPicture = picture(signUp400, signUp800, signUp1200, 1089);
export const notFoundPicture = picture(notFound400, notFound800, notFound1200, 777);
