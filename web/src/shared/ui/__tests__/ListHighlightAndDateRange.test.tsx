import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DateRangePicker, rangeDays } from "../DateRangePicker";
import { LIST_HIGHLIGHT_ITEM, ListHighlight } from "../ListHighlight";
import { ScrollArea } from "../ScrollArea";

describe("ListHighlight", () => {
	it("首次进入原地出现，之后在条目间滑动，离开后淡出", () => {
		render(
			<ListHighlight data-testid="list">
				<button type="button" {...LIST_HIGHLIGHT_ITEM}>
					甲
				</button>
				<button type="button" {...LIST_HIGHLIGHT_ITEM}>
					乙
				</button>
				<button type="button">不跟随</button>
			</ListHighlight>,
		);
		const list = screen.getByTestId("list");
		expect(list.className).toContain("lg-hl");

		fireEvent.pointerOver(screen.getByText("甲"), { pointerType: "mouse" });
		expect(list.dataset.hlVisible).toBe("true");
		expect(list.dataset.hlJump).toBe("true");

		fireEvent.pointerOver(screen.getByText("乙"), { pointerType: "mouse" });
		expect(list.dataset.hlJump).toBe("false");

		fireEvent.pointerLeave(list);
		expect(list.dataset.hlVisible).toBe("false");
	});

	it("触摸不触发悬停滑块，未标记的元素也不跟随", () => {
		render(
			<ListHighlight data-testid="list">
				<button type="button" {...LIST_HIGHLIGHT_ITEM}>
					甲
				</button>
				<button type="button">不跟随</button>
			</ListHighlight>,
		);
		const list = screen.getByTestId("list");
		fireEvent.pointerOver(screen.getByText("甲"), { pointerType: "touch" });
		expect(list.dataset.hlVisible).toBeUndefined();
		fireEvent.pointerOver(screen.getByText("不跟随"), { pointerType: "mouse" });
		expect(list.dataset.hlVisible).toBeUndefined();
	});
});

describe("DateRangePicker", () => {
	const value = { from: "2026-11-26", to: "2026-12-09" };
	const presets = [
		{ label: "最近 7 天", range: { from: "2026-12-03", to: "2026-12-09" } },
		{ label: "最近 30 天", range: { from: "2026-11-10", to: "2026-12-09" } },
	];

	it("计算闭区间天数", () => {
		expect(rangeDays(value)).toBe(14);
		expect(rangeDays({ from: "2026-12-09", to: "2026-12-09" })).toBe(1);
	});

	it("触发器显示区间与天数；选预设后点应用才生效", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(
			<DateRangePicker
				value={value}
				onChange={onChange}
				presets={presets}
				max="2026-12-09"
			/>,
		);

		const trigger = screen.getByRole("button", { name: /11 月 26 日 – 12 月 9 日/ });
		expect(within(trigger).getByText("14 天")).toBeTruthy();

		await user.click(trigger);
		const dialog = await screen.findByRole("dialog", { name: "选择日期范围" });
		await user.click(within(dialog).getByRole("button", { name: "最近 7 天" }));
		expect(onChange).not.toHaveBeenCalled();
		expect(within(dialog).getByText(/12 月 3 日 – 12 月 9 日 · 7 天/)).toBeTruthy();

		await user.click(within(dialog).getByRole("button", { name: "应用" }));
		expect(onChange).toHaveBeenCalledWith({ from: "2026-12-03", to: "2026-12-09" });
	});

	it("取消不改动当前值", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(
			<DateRangePicker
				value={value}
				onChange={onChange}
				presets={presets}
				max="2026-12-09"
			/>,
		);
		await user.click(screen.getByRole("button", { name: /11 月 26 日/ }));
		const dialog = await screen.findByRole("dialog", { name: "选择日期范围" });
		await user.click(within(dialog).getByRole("button", { name: "最近 30 天" }));
		await user.click(within(dialog).getByRole("button", { name: "取消" }));
		expect(onChange).not.toHaveBeenCalled();
	});
});

describe("ScrollArea", () => {
	it("视口可聚焦并带可访问名称，内容照常渲染", () => {
		render(
			<ScrollArea className="h-40" aria-label="明细">
				<p>第一行</p>
			</ScrollArea>,
		);
		const viewport = screen.getByLabelText("明细");
		expect(viewport.tabIndex).toBe(0);
		expect(screen.getByText("第一行")).toBeTruthy();
	});
});
