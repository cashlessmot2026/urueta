import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// BASE_PATH lo define el workflow de GitHub Pages (/urueta/). En local es "/".
export default defineConfig({
  base: process.env.BASE_PATH || "/",
  plugins: [react()],
  build: {
    target: "es2019",
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom"],
          supabase: ["@supabase/supabase-js"],
        },
      },
    },
  },
});
