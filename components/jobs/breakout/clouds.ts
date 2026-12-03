// Compatibility for the previous landscape integration. The coherent sky
// replaces the repeated cutout-cloud layer and its eight draw calls.
export { createSky as createClouds } from "./sky";
