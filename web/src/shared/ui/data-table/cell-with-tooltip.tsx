import { Tooltip } from "@heroui/react";
import { cn } from "@shared/lib/cn";
import {
	Children,
	cloneElement,
	isValidElement,
	type ReactElement,
	type ReactNode,
	useRef,
	useState,
} from "react";

interface CellWithTooltipProps {
	children: ReactNode;
	/** 提供即开启提示并始终显示；省略号截断且未提供时仅在确实被截断时出现 */
	tooltip?: string;
	ellipsis?: boolean;
}

const TRUNCATE_CLASS = "v-table__truncate";

function extractText(node: ReactNode): string {
	if (node == null) return "";
	if (typeof node === "string" || typeof node === "number") return String(node);
	if (Array.isArray(node)) return node.map(extractText).join("");
	if (isValidElement(node)) {
		const element = node as ReactElement<{ children?: ReactNode }>;
		return extractText(element.props.children);
	}
	return "";
}

function toTruncatingElement(child: ReactNode): ReactElement<{ className?: string }> {
	if (typeof child === "string" || typeof child === "number") {
		return <span className={TRUNCATE_CLASS}>{child}</span>;
	}
	const only = Children.count(child) === 1 ? Children.toArray(child)[0] : null;
	if (isValidElement(only)) {
		const element = only as ReactElement<{ className?: string }>;
		return cloneElement(element, { className: cn(element.props.className, TRUNCATE_CLASS) });
	}
	return <span className={TRUNCATE_CLASS}>{child}</span>;
}

/** 单元格省略号截断与悬停提示（移植自 violet CellWithTooltip，底层复用 HeroUI Tooltip）。 */
export function CellWithTooltip({ children, tooltip, ellipsis }: CellWithTooltipProps) {
	const tip = tooltip ?? (ellipsis ? extractText(children) : undefined);
	const wrapRef = useRef<HTMLSpanElement>(null);
	const [isTruncated, setIsTruncated] = useState(true);

	if (tip == null || tip === "") return ellipsis ? toTruncatingElement(children) : children;

	const truncatedOnly = Boolean(ellipsis && tooltip == null);
	const checkOverflow = () => {
		if (!truncatedOnly) return;
		const el = wrapRef.current?.firstElementChild as HTMLElement | null;
		if (!el) return;
		setIsTruncated(el.scrollWidth > el.clientWidth + 1);
	};

	const content = ellipsis ? toTruncatingElement(children) : children;
	if (truncatedOnly && !isTruncated) {
		return (
			<span ref={wrapRef} onMouseEnter={checkOverflow} className="min-w-0 max-w-full">
				{content}
			</span>
		);
	}

	return (
		<Tooltip.Root delay={320} closeDelay={0}>
			<Tooltip.Trigger className="min-w-0 max-w-full outline-none">
				<span
					ref={wrapRef}
					onMouseEnter={checkOverflow}
					className={cn("block min-w-0 max-w-full", !ellipsis && "v-table__tip-target")}
				>
					{content}
				</span>
			</Tooltip.Trigger>
			<Tooltip.Content
				placement="top"
				offset={6}
				containerPadding={12}
				className="z-[90] max-w-[280px] rounded-xl bg-ink px-3 py-1.5 text-xs leading-relaxed text-paper shadow-[var(--shadow-soft)]"
			>
				{tip}
			</Tooltip.Content>
		</Tooltip.Root>
	);
}
