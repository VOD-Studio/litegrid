import { Modal } from "@heroui/react";
import type { ReactNode } from "react";
import { ScrollArea } from "./ScrollArea";

export interface DialogShellProps {
	open: boolean;
	onClose: () => void;
	title: string;
	description?: string;
	/** 弹窗尺寸 */
	size?: "sm" | "md" | "lg";
	/** 移动端是否贴底弹起 */
	mobileSheet?: boolean;
	footer?: ReactNode;
	children: ReactNode;
}

/**
 * 基于 HeroUI v3 Modal 封装的受控响应式对话框壳，自动处理焦点陷阱、遮罩与 ESC 关闭。
 */
export function DialogShell({
	open,
	onClose,
	title,
	description,
	size = "md",
	mobileSheet = false,
	footer,
	children,
}: DialogShellProps) {
	return (
		<Modal.Backdrop
			isOpen={open}
			onOpenChange={(next) => {
				if (!next) onClose();
			}}
			variant="blur"
		>
			<Modal.Container
				size={size}
				scroll="inside"
				placement={mobileSheet ? "auto" : "center"}
			>
				<Modal.Dialog>
					<Modal.CloseTrigger />
					<Modal.Header>
						<Modal.Heading className="font-display text-xl font-semibold">
							{title}
						</Modal.Heading>
						{description && (
							<p className="mt-1.5 text-[13px] leading-relaxed text-muted">
								{description}
							</p>
						)}
					</Modal.Header>
					<Modal.Body className="flex min-h-0 flex-auto flex-col overflow-hidden p-0">
						<ScrollArea
							className="flex-auto"
							fadeColor="var(--overlay)"
							viewportClassName="px-1 py-3"
							aria-label={`${title}内容`}
						>
							{children}
						</ScrollArea>
					</Modal.Body>
					{footer && <Modal.Footer className="gap-2">{footer}</Modal.Footer>}
				</Modal.Dialog>
			</Modal.Container>
		</Modal.Backdrop>
	);
}
