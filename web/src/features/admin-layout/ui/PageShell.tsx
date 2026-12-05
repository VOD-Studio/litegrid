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
 * 统一标题、副标题、顶栏 Portal 操作对齐、sticky 工具栏与内部独立滚动区。
 */
export function PageShell({ title, description, action, sticky, children }: PageShellProps) {
	const scrollRef = useRef<HTMLDivElement>(null);
	const [scrolled, setScrolled] = useState(false);
	const headerSlot = useContext(AdminHeaderActionSlotContext);
	const portalAction = Boolean(action && headerSlot && !description && !title);

	useEffect(() => {
		const el = scrollRef.current;
		if (!el) return;
		const onScroll = () => setScrolled(el.scrollTop > 8);
		onScroll();
		el.addEventListener("scroll", onScroll);
		return () => el.removeEventListener("scroll", onScroll);
	}, []);

	const portaled = portalAction && headerSlot ? createPortal(action, headerSlot) : null;
	const inlineAction = !portalAction ? action : null;

	return (
		<div className="flex h-full min-h-0 flex-col">
			{portaled}
			{(title || description || inlineAction || sticky) && (
				<div
					className={`relative z-10 shrink-0 bg-white px-5 pt-6 pb-3 transition-shadow md:px-8 ${
						scrolled ? "border-b border-zinc-200/80 shadow-xs" : ""
					}`}
				>
					{(title || description || inlineAction) && (
						<div className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-start sm:justify-between">
							<div className="space-y-1">
								{title && (
									<h1 className="text-xl font-semibold tracking-tight text-zinc-950">
										{title}
									</h1>
								)}
								{description && (
									<p className="text-xs text-zinc-500">{description}</p>
								)}
							</div>
							{inlineAction && (
								<div className="flex flex-wrap items-center gap-2 sm:ml-auto">
									{inlineAction}
								</div>
							)}
						</div>
					)}
					{sticky}
				</div>
			)}
			<div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
				<div className="flex min-h-full flex-col gap-5 px-4 pt-2 pb-8 md:px-8">
					{children}
				</div>
			</div>
		</div>
	);
}
