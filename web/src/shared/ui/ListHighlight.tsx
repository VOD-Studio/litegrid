import { cn } from "@shared/lib/cn";
import { createElement, type HTMLAttributes, type ReactNode, useEffect, useRef } from "react";

/** 条目标记：带此属性的后代元素会被悬停滑块跟随。 */
export const LIST_HIGHLIGHT_ITEM = { "data-hl-item": "" } as const;

/** 量出条目相对容器内容盒的位置；沿 offsetParent 链累加，不受外层缩放与滚动影响。 */
function measure(item: HTMLElement, box: HTMLElement) {
	let x = 0;
	let y = 0;
	let node: HTMLElement | null = item;
	while (node && node !== box) {
		x += node.offsetLeft;
		y += node.offsetTop;
		node = node.offsetParent as HTMLElement | null;
	}
	if (node === box) return { x, y };
	// 容器不在 offsetParent 链上时退回到视口矩形差值（加上容器自身滚动）
	const a = item.getBoundingClientRect();
	const b = box.getBoundingClientRect();
	return { x: a.left - b.left + box.scrollLeft, y: a.top - b.top + box.scrollTop };
}

/**
 * 列表悬停滑块：容器（需带 `lg-hl` 类）的 ::before 作为一块底色，在 `data-hl-item` 条目之间滑动（对应 violet ListHighlight）。
 * 从容器外进入时原地淡入不滑动；离开容器淡出；键盘焦点同样驱动。不接管点击、选择与键盘导航。
 */
export function useListHighlight<T extends HTMLElement>() {
	const ref = useRef<T>(null);
	useEffect(() => {
		const box = ref.current;
		if (!box) return;
		// 嵌套列表各自只跟随自己的条目
		box.dataset.hlRoot = "";
		let pointerInside = false;
		const show = (target: EventTarget | null) => {
			const item = (target as Element | null)?.closest?.<HTMLElement>("[data-hl-item]");
			if (!item || !box.contains(item) || item.closest("[data-hl-root]") !== box) return;
			if (item.matches("[aria-disabled='true'],:disabled")) return;
			const { x, y } = measure(item, box);
			const wasVisible = box.dataset.hlVisible === "true";
			box.style.setProperty("--hl-x", `${x}px`);
			box.style.setProperty("--hl-y", `${y}px`);
			box.style.setProperty("--hl-w", `${item.offsetWidth}px`);
			box.style.setProperty("--hl-h", `${item.offsetHeight}px`);
			box.dataset.hlJump = wasVisible ? "false" : "true";
			box.dataset.hlVisible = "true";
		};
		const hide = () => {
			box.dataset.hlVisible = "false";
		};
		const onOver = (e: PointerEvent) => {
			if (e.pointerType === "touch") return;
			pointerInside = true;
			show(e.target);
		};
		const onLeave = () => {
			pointerInside = false;
			if (!box.contains(document.activeElement)) hide();
		};
		const onFocusIn = (e: FocusEvent) => {
			if ((e.target as HTMLElement).matches(":focus-visible")) show(e.target);
		};
		const onFocusOut = (e: FocusEvent) => {
			if (!pointerInside && !box.contains(e.relatedTarget as Node | null)) hide();
		};
		box.addEventListener("pointerover", onOver);
		box.addEventListener("pointerleave", onLeave);
		box.addEventListener("focusin", onFocusIn);
		box.addEventListener("focusout", onFocusOut);
		return () => {
			box.removeEventListener("pointerover", onOver);
			box.removeEventListener("pointerleave", onLeave);
			box.removeEventListener("focusin", onFocusIn);
			box.removeEventListener("focusout", onFocusOut);
		};
	}, []);
	return ref;
}

export interface ListHighlightProps extends HTMLAttributes<HTMLElement> {
	/** 渲染的元素，默认 div */
	as?: "div" | "nav" | "ul" | "ol" | "section";
	/** 滑块底色，默认 surface-secondary */
	color?: string;
	/** 滑块圆角（px） */
	radius?: number;
	children?: ReactNode;
}

/** 带悬停滑块的列表容器；条目上展开 {@link LIST_HIGHLIGHT_ITEM}。 */
export function ListHighlight({
	as = "div",
	color,
	radius,
	className,
	style,
	children,
	...rest
}: ListHighlightProps) {
	const ref = useListHighlight<HTMLElement>();
	return createElement(
		as,
		{
			...rest,
			ref,
			className: cn("lg-hl", className),
			style: {
				...style,
				...(color ? { "--hl-color": color } : null),
				...(radius !== undefined ? { "--hl-radius": `${radius}px` } : null),
			},
		},
		children,
	);
}
