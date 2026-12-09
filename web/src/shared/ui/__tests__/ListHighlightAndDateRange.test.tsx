import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DateRangePicker, rangeDays } from "../DateRangePicker";
import { LIST_HIGHLIGHT_ITEM, ListHighlight } from "../ListHighlight";
import { ScrollArea } from "../ScrollArea";

const stylesCss = readFileSync(resolve(import.meta.dirname, "../../../styles.css"), "utf8");

/** 提取指定 @layer 块内的 CSS，用于断言组件样式处于正确级联层。 */
function extractCssLayer(css: string, layerName: string): { inside: string; outside: string } {
	const cleaned = css.replace(/\/\*[\s\S]*?\*\//g, "");
	const insideParts: string[] = [];
	let outside = "";
	let cursor = 0;
	const re = new RegExp(`@layer\\s+${layerName}\\s*\\{`, "g");
	for (let match = re.exec(cleaned); match; match = re.exec(cleaned)) {
		outside += cleaned.slice(cursor, match.index);
		let depth = 1;
		let i = match.index + match[0].length;
		const start = i;
		while (i < cleaned.length && depth > 0) {
			if (cleaned[i] === "{") depth++;
			else if (cleaned[i] === "}") depth--;
			i++;
		}
		insideParts.push(cleaned.slice(start, i - 1));
		cursor = i;
	}
	outside += cleaned.slice(cursor);
	return { inside: insideParts.join("\n"), outside };
}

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

	it(".lg-hl 与 .lg-sa 必须声明在 @layer components 内，避免无层 position:relative 压过 absolute 导致滚动容器失效", () => {
		const { inside, outside } = extractCssLayer(stylesCss, "components");
		expect(inside).toMatch(/\.lg-hl\s*\{[^}]*position:\s*relative/);
		expect(inside).toMatch(/\.lg-sa\s*\{[^}]*position:\s*relative/);
		expect(inside).toMatch(/\.lg-sa__viewport\s*\{[^}]*padding:\s*4px/);
		expect(outside).not.toMatch(/\.lg-hl\b/);
		expect(outside).not.toMatch(/\.lg-sa\b/);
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

	it("保留 viewportProps 的 aria-label、onScroll 与外层 style", () => {
		const onScroll = vi.fn();
		const { container } = render(
			<ScrollArea
				className="max-h-40"
				style={{ right: 120 }}
				viewportProps={{
					"aria-label": "结果",
					onScroll,
				}}
			>
				<p>选项一</p>
			</ScrollArea>,
		);
		const outer = container.firstElementChild as HTMLElement;
		expect(outer.style.right).toBe("120px");
		const viewport = screen.getByRole("region", { name: "结果" });
		fireEvent.scroll(viewport);
		expect(onScroll).toHaveBeenCalledTimes(1);
	});
});
