import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base so the build works on Vercel, GitHub Pages subpaths, or Capacitor.
export default defineConfig({
  base: "./",
  plugins: [react()],
});
