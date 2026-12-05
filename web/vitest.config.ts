import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [react()],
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
	test: {
		environment: "jsdom",
		globals: true,
		setupFiles: ["./src/test/setup.ts"],
	},
});
