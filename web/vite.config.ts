import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [
		tanstackRouter({
			target: "react",
			autoCodeSplitting: true,
		}),
		react(),
		tailwindcss(),
	],
	resolve: {
		alias: {
			"@": path.resolve(import.meta.dirname, "./src"),
			"@routes": path.resolve(import.meta.dirname, "./src/routes"),
			"@widgets": path.resolve(import.meta.dirname, "./src/widgets"),
			"@features": path.resolve(import.meta.dirname, "./src/features"),
			"@entities": path.resolve(import.meta.dirname, "./src/entities"),
			"@shared": path.resolve(import.meta.dirname, "./src/shared"),
		},
	},
	server: {
		proxy: {
			"/api": {
				target: `http://127.0.0.1:${process.env.API_PORT || process.env.PORT || "8080"}`,
				changeOrigin: true,
			},
		},
	},
});
