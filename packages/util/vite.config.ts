import { defineConfig } from "vite-plus";
import { packageViteConfig } from "../oxlint-config/config";

// Literal object: Vite+ reads task config statically when deps are not installed.
export default defineConfig({
  test: packageViteConfig.test,
  lint: packageViteConfig.lint,
});
