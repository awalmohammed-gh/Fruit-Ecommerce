// The animation engine behind every <m.*> element, loaded by <LazyMotion> in App.tsx as its own script so it is
// not part of the first download. domAnimation covers everything the app uses: animate, variants, exit,
// hover/tap/focus and whileInView. Layout and drag animations would need domMax instead.
export { domAnimation as default } from "motion/react";
