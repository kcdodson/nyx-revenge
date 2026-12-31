import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// Relative base so the game works on Vercel, GitHub Pages subpaths, or Capacitor.
export default defineConfig(({ command, mode }) => {
  const protectedBuild = command === "build" && mode === "protected";
  return {
    base: "./",
    plugins: protectedBuild
      ? [react(), viteSingleFile({ removeViteModuleLoader: true })]
      : [react()],
    ...(protectedBuild ? { publicDir: false as const } : {}),
    build: { sourcemap: false },
  };
});
