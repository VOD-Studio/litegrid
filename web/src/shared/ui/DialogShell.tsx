import { cn } from "@shared/lib/cn";
import { X } from "lucide-react";
import { type ReactNode, useEffect } from "react";

export interface DialogShellProps {
	open: boolean;
	onClose: () => void;
	title: string;
	description?: string;
	/** 桌面弹窗宽度 */
	size?: "sm" | "md" | "lg";
	/** 移动端是否贴底弹起（适合现场快速录问题等高频操作） */
	mobileSheet?: boolean;
	footer?: ReactNode;
	children: ReactNode;
}

/**
 * 响应式对话框壳：桌面端居中圆角卡片，移动端可选底部抽屉，支持 ESC 关闭。
 */
export function DialogShell({
	open,
	onClose,
	title,
	description,
	size = "md",
	mobileSheet = true,
	footer,
	children,
}: DialogShellProps) {
	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open, onClose]);

	if (!open) return null;

	const maxWidth = size === "sm" ? "sm:max-w-md" : size === "lg" ? "sm:max-w-2xl" : "sm:max-w-lg";

	return (
		<div
			className={cn(
				"fixed inset-0 z-40 flex justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4",
				mobileSheet ? "items-end" : "items-center p-4",
			)}
			onClick={onClose}
			role="dialog"
			aria-modal="true"
			aria-label={title}
		>
			<div
				className={cn(
					"flex max-h-[92dvh] w-full flex-col overflow-hidden bg-white shadow-2xl",
					mobileSheet ? "rounded-t-2xl sm:rounded-2xl" : "rounded-2xl",
					maxWidth,
				)}
				onClick={(e) => e.stopPropagation()}
			>
				<div className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-200/80 px-5 py-4">
					<div className="min-w-0">
						<h2 className="text-base font-semibold text-zinc-900">{title}</h2>
						{description && (
							<p className="mt-0.5 text-xs text-zinc-500">{description}</p>
						)}
					</div>
					<button
						type="button"
						onClick={onClose}
						className="flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
						aria-label="关闭弹窗"
					>
						<X className="size-4" />
					</button>
				</div>
				<div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
				{footer && (
					<div className="safe-bottom flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-zinc-200/80 bg-zinc-50/70 px-5 py-3">
						{footer}
					</div>
				)}
			</div>
		</div>
	);
}
