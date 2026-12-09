import { Tooltip } from "@heroui/react";
import { Info } from "lucide-react";
import type { ReactNode } from "react";

/**
 * 说明提示：标签旁的 ⓘ 图标，悬停或键盘聚焦时显示深色气泡。
 * 基于 HeroUI Tooltip 浮层渲染，不被父级 overflow 容器裁切且自动避让视口边缘；
 * 用于收纳不影响操作的辅助说明，错误与校验信息不要放进来。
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
	return (
		<Tooltip.Root delay={120} closeDelay={80}>
			<Tooltip.Trigger
				className="lg-tip inline-flex items-center justify-center"
				aria-label={label}
			>
				<Info className="size-[15px]" aria-hidden="true" />
			</Tooltip.Trigger>
			<Tooltip.Content
				placement={placement}
				offset={8}
				containerPadding={12}
				className="z-[90] max-w-[300px] rounded-[10px] bg-ink px-3 py-[9px] text-left text-[12.5px] leading-[1.65] font-normal break-words whitespace-normal text-paper-2 shadow-[var(--shadow-soft)]"
			>
				{children}
			</Tooltip.Content>
		</Tooltip.Root>
	);
}
