import { cn } from "@shared/lib/cn";
import type { ReactNode } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";

export interface SheetProps {
	open: boolean;
	onClose: () => void;
	/** 无障碍名称（对话框标题） */
	ariaLabel: string;
	/** right：桌面侧滑抽屉；bottom：移动端底部抽屉；center：居中对话框 */
	side?: "right" | "bottom" | "center";
	/** 桌面抽屉或居中弹窗的期望宽度（px）；默认 right=760、center=480 */
	width?: number;
	className?: string;
	children: ReactNode;
}

/**
 * 统一的浮层壳：遮罩 + 抽屉/对话框，进出场动效对齐 violet 抽屉令牌
 * （进入 320ms cubic-bezier(0.22,1,0.36,1)，退出 220ms），焦点陷阱与 Esc 关闭由 React Aria 处理。
 */
export function Sheet({
	open,
	onClose,
	ariaLabel,
	side = "right",
	width,
	className,
	children,
}: SheetProps) {
	const widthStyle =
		side === "right"
			? { width: `min(${width ?? 760}px, calc(100vw - 20px))` }
			: side === "center"
				? { width: `min(${width ?? 480}px, calc(100vw - 32px))` }
				: undefined;

	return (
		<ModalOverlay
			isOpen={open}
			onOpenChange={(next) => {
				if (!next) onClose();
			}}
			isDismissable
			className="lg-overlay fixed inset-0 z-50 bg-[rgba(15,27,45,0.25)]"
		>
			<Modal
				style={widthStyle}
				className={cn(
					"lg-sheet fixed bg-paper shadow-[var(--shadow-soft)] outline-none",
					side === "right" &&
						"top-2.5 right-2.5 bottom-2.5 flex flex-col overflow-hidden rounded-[20px]",
					side === "bottom" &&
						"inset-x-0 bottom-0 flex max-h-[94dvh] flex-col overflow-hidden rounded-t-[28px]",
					side === "center" &&
						"top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-white p-8",
					className,
				)}
				data-side={side}
			>
				<Dialog
					aria-label={ariaLabel}
					className="flex min-h-0 flex-1 flex-col outline-none"
				>
					{children}
				</Dialog>
			</Modal>
		</ModalOverlay>
	);
}
