import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// JSDOM 缺少 CSS.escape，补齐以兼容 React Aria / HeroUI Modal 焦点与选择器逻辑
if (typeof globalThis.CSS === "undefined") {
	Object.defineProperty(globalThis, "CSS", {
		value: {
			escape: (v: string) => v.replace(/([^\w-])/g, "\\$1"),
		},
		configurable: true,
	});
} else if (typeof globalThis.CSS.escape !== "function") {
	globalThis.CSS.escape = (v: string) => v.replace(/([^\w-])/g, "\\$1");
}

if (typeof globalThis.ResizeObserver === "undefined") {
	globalThis.ResizeObserver = class ResizeObserver {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
}

// JSDOM 缺少 Element.getAnimations，补齐以兼容 React Aria SharedElementTransition（HeroUI Tabs 指示条）
if (typeof Element !== "undefined" && typeof Element.prototype.getAnimations !== "function") {
	Element.prototype.getAnimations = () => [];
}

afterEach(() => {
	cleanup();
});
