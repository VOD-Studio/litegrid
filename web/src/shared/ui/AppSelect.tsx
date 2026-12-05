import { Label, ListBox, Select } from "@heroui/react";
import type { Key } from "react-aria-components";

export interface SelectOption {
	value: string;
	label: string;
	description?: string;
}

export interface AppSelectProps {
	/** 字段标签（可选） */
	label?: string;
	/** 占位提示 */
	placeholder?: string;
	/** 选项列表 */
	options: SelectOption[];
	/** 当前选中值 */
	value: string;
	/** 变更回调 */
	onChange: (value: string) => void;
	/** 是否禁用 */
	isDisabled?: boolean;
	/** 是否占满宽度 */
	fullWidth?: boolean;
	/** 无障碍名称（未提供 label 时使用） */
	ariaLabel?: string;
	/** 附加样式 */
	className?: string;
}

/**
 * 基于 HeroUI v3 Select + ListBox 的统一单选下拉控件，替代原生 <select>。
 */
export function AppSelect({
	label,
	placeholder = "请选择",
	options,
	value,
	onChange,
	isDisabled = false,
	fullWidth = true,
	ariaLabel,
	className,
}: AppSelectProps) {
	const handleSelectionChange = (key: Key | null) => {
		if (key === null) return;
		onChange(String(key));
	};

	return (
		<Select
			aria-label={label ? undefined : (ariaLabel ?? placeholder)}
			placeholder={placeholder}
			fullWidth={fullWidth}
			isDisabled={isDisabled}
			value={value || null}
			onChange={handleSelectionChange}
			className={className}
		>
			{label && <Label>{label}</Label>}
			<Select.Trigger>
				<Select.Value />
				<Select.Indicator />
			</Select.Trigger>
			<Select.Popover>
				<ListBox>
					{options.map((opt) => (
						<ListBox.Item key={opt.value} id={opt.value} textValue={opt.label}>
							<div className="flex flex-col">
								<span className="text-sm">{opt.label}</span>
								{opt.description && (
									<span className="text-xs text-muted">{opt.description}</span>
								)}
							</div>
							<ListBox.ItemIndicator />
						</ListBox.Item>
					))}
				</ListBox>
			</Select.Popover>
		</Select>
	);
}
