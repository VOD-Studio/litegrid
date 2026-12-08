import { Info } from "lucide-react";
import { type ReactNode, useId } from "react";

/**
 * 说明提示：标签旁的 ⓘ 图标，悬停或键盘聚焦时显示深色气泡。
 * 用于收纳不影响操作的辅助说明；错误与校验信息不要放进来。
 */
export function Tip({
	children,
	label = "说明",
	placement = "top",
}: {
	children: ReactNode;
	label?: string;
	placement?: "top" | "bottom";
}) {
	const id = useId();
	return (
		<button
			type="button"
			className="lg-tip"
			data-placement={placement}
			aria-label={label}
			aria-describedby={id}
		>
			<Info className="size-[15px]" aria-hidden="true" />
			<span className="lg-tip__bubble" role="tooltip" id={id}>
				{children}
			</span>
		</button>
	);
}
