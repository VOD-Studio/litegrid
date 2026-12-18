import { ScrollArea } from "@shared/ui/ScrollArea";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const AdminHeaderActionSlotContext = createContext<HTMLElement | null>(null);

/** 向子路由 PageShell 暴露顶栏右侧操作插槽，使标题与页面操作落在同一行（参考 violet）。 */
export function AdminHeaderActionSlotProvider({
	slot,
	children,
}: {
	slot: HTMLElement | null;
	children: ReactNode;
}) {
	return (
		<AdminHeaderActionSlotContext.Provider value={slot}>
			{children}
		</AdminHeaderActionSlotContext.Provider>
	);
}

export interface PageShellProps {
	/** 页面标题 */
	title?: string;
	/** 副标题描述 */
	description?: string;
	/** 标题区右侧主操作按钮 */
	action?: ReactNode;
	/** 固定在顶部的筛选/工具条 */
	sticky?: ReactNode;
	/** 页面主体内容 */
	children: ReactNode;
}

/**
 * 后台页面统一内容壳（参考 violet PageShell）：
 * 标题、副标题、操作区与内部独立滚动区；滚动后顶栏以 shadow-soft 浮起而不加描边。
 */
export function PageShell({ title, description, action, sticky, children }: PageShellProps) {
	const scrollRef = useRef<HTMLDivElement>(null);
	const [scrolled, setScrolled] = useState(false);
	const headerSlot = useContext(AdminHeaderActionSlotContext);
	const portalAction = Boolean(action && headerSlot && !description && !title);

	useEffect(() => {
		const el = scrollRef.current;
		if (el) setScrolled(el.scrollTop > 8);
	}, []);

	const portaled = portalAction && headerSlot ? createPortal(action, headerSlot) : null;
	const inlineAction = !portalAction ? action : null;

	return (
		<div className="flex h-full min-h-0 flex-col bg-background">
			{portaled}
			{(title || description || inlineAction || sticky) && (
				<div
					className={`relative z-10 shrink-0 border-b border-border bg-white px-4 pt-4 pb-3.5 transition-shadow md:px-8 md:pt-5 md:pb-4 ${
						scrolled ? "shadow-[var(--shadow-soft)]" : ""
					}`}
				>
					{(title || description || inlineAction) && (
						<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
							<div className="min-w-0 space-y-1">
								{title && (
									<h1 className="font-display text-xl leading-tight font-bold tracking-tight text-foreground sm:text-2xl">
										{title}
									</h1>
								)}
								{description && (
									<p className="text-xs leading-relaxed text-muted sm:text-[13px]">
										{description}
									</p>
								)}
							</div>
							{inlineAction && (
								<div className="flex flex-wrap items-center gap-2 sm:ml-auto sm:shrink-0">
									{inlineAction}
								</div>
							)}
						</div>
					)}
					{sticky && <div className="mt-3">{sticky}</div>}
				</div>
			)}
			<ScrollArea
				className="flex-1"
				viewportRef={scrollRef}
				viewportClassName="p-0"
				viewportProps={{ onScroll: (e) => setScrolled(e.currentTarget.scrollTop > 8) }}
				aria-label={title ? `${title}内容` : "页面内容"}
			>
				<div className="flex min-h-full flex-col gap-4 px-4 py-4 pb-10 md:px-8 md:py-5">
					{children}
				</div>
			</ScrollArea>
		</div>
	);
}
