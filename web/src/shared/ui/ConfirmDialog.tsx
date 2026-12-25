import { cn } from "@shared/lib/cn";
import { DialogShell } from "@shared/ui/DialogShell";

export interface ConfirmDialogProps {
	open: boolean;
	title: string;
	description?: string;
	body?: string;
	confirmLabel?: string;
	cancelLabel?: string;
	danger?: boolean;
	pending?: boolean;
	onClose: () => void;
	onConfirm: () => void | Promise<void>;
}

/**
 * 统一应用内确认弹窗（替代易被移动端/WebView 拦截的原生 window.confirm）。
 */
export function ConfirmDialog({
	open,
	title,
	description,
	body,
	confirmLabel = "确认删除",
	cancelLabel = "取消",
	danger = true,
	pending = false,
	onClose,
	onConfirm,
}: ConfirmDialogProps) {
	return (
		<DialogShell
			open={open}
			onClose={() => {
				if (!pending) onClose();
			}}
			title={title}
			description={description}
			size="sm"
		>
			<div className="space-y-4 px-1 pb-2 text-xs">
				{body && (
					<div
						className={cn(
							"rounded-xl border px-3.5 py-3 leading-relaxed",
							danger
								? "border-rose-200 bg-rose-50/70 text-rose-900"
								: "border-line bg-paper text-foreground",
						)}
					>
						{body}
					</div>
				)}
				<div className="flex justify-end gap-2">
					<button
						type="button"
						disabled={pending}
						onClick={onClose}
						className="h-9 rounded-lg border border-line bg-white px-4 font-medium text-foreground hover:bg-paper disabled:opacity-50"
					>
						{cancelLabel}
					</button>
					<button
						type="button"
						disabled={pending}
						onClick={() => void onConfirm()}
						className={cn(
							"h-9 rounded-lg px-4 font-semibold text-white disabled:opacity-50",
							danger
								? "bg-rose-600 hover:bg-rose-700"
								: "bg-brand hover:bg-brand-deep",
						)}
					>
						{pending ? "处理中…" : confirmLabel}
					</button>
				</div>
			</div>
		</DialogShell>
	);
}
