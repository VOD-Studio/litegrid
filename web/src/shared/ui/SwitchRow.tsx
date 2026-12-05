import { Description, Label, Switch } from "@heroui/react";
import { cn } from "@shared/lib/cn";

export interface SwitchRowProps {
	title: string;
	description?: string;
	isSelected: boolean;
	onChange: (next: boolean) => void;
	isDisabled?: boolean;
	className?: string;
}

/**
 * 基于 HeroUI v3 Switch 的左右对齐开关行：
 * 文字标题与说明位于左侧，开关控件固定在右侧，避免 HeroUI `.switch` 默认纵向 flex-col 导致居中堆叠。
 */
export function SwitchRow({
	title,
	description,
	isSelected,
	onChange,
	isDisabled,
	className,
}: SwitchRowProps) {
	return (
		<Switch
			isSelected={isSelected}
			onChange={onChange}
			isDisabled={isDisabled}
			className={cn("w-full", className)}
		>
			<Switch.Content className="flex w-full items-center justify-between gap-4">
				<div className="min-w-0 flex-1 text-left">
					<Label className="block cursor-pointer text-sm font-medium text-foreground">
						{title}
					</Label>
					{description && (
						<Description className="mt-0.5 block text-xs leading-relaxed text-muted">
							{description}
						</Description>
					)}
				</div>
				<Switch.Control className="shrink-0">
					<Switch.Thumb />
				</Switch.Control>
			</Switch.Content>
		</Switch>
	);
}
