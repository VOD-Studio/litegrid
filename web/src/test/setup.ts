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

// JSDOM 缺少指针捕获 API，补齐以兼容 sonner 的轻扫关闭与自定义拖动
if (typeof Element !== "undefined" && typeof Element.prototype.setPointerCapture !== "function") {
	Element.prototype.setPointerCapture = () => {};
	Element.prototype.releasePointerCapture = () => {};
	Element.prototype.hasPointerCapture = () => false;
}

afterEach(() => {
	cleanup();
});
