import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { type LightboxTarget, PhotoLightbox } from "../PhotoLightbox";
import { ProgressiveImage } from "../ProgressiveImage";

const photo = (n: string) => ({ thumbUrl: `/t/${n}`, fullUrl: `/f/${n}` });
const groups = [
	{ label: "整改前", photos: [photo("b1"), photo("b2")] },
	{ label: "整改后", photos: [photo("a1")] },
];

function Harness({ initial }: { initial: LightboxTarget | null }) {
	const [target, setTarget] = useState<LightboxTarget | null>(initial);
	return (
		<>
			<span data-testid="target">
				{target ? `${target.group}-${target.index}-${target.mode ?? "single"}` : "closed"}
			</span>
			<PhotoLightbox
				title="配电箱未上锁"
				groups={groups}
				target={target}
				onTargetChange={setTarget}
			/>
		</>
	);
}

describe("PhotoLightbox", () => {
	it("方向键跨组切换，Esc 关闭", () => {
		render(<Harness initial={{ group: 0, index: 1 }} />);
		expect(screen.getByRole("dialog", { name: "查看照片：配电箱未上锁" })).toBeTruthy();
		expect(screen.getByText(/整改前 2 \/ 2/)).toBeTruthy();

		fireEvent.keyDown(window, { key: "ArrowRight" });
		expect(screen.getByTestId("target").textContent).toBe("1-0-single");

		fireEvent.keyDown(window, { key: "ArrowRight" });
		expect(screen.getByTestId("target").textContent).toBe("0-0-single");

		fireEvent.keyDown(window, { key: "Escape" });
		expect(screen.getByTestId("target").textContent).toBe("closed");
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("缩略条选中项用 aria-pressed 标出，点另一组的缩略图直接跳过去", async () => {
		const user = userEvent.setup();
		render(<Harness initial={{ group: 0, index: 0 }} />);
		expect(
			screen.getByRole("button", { name: "整改前第 1 张" }).getAttribute("aria-pressed"),
		).toBe("true");
		await user.click(screen.getByRole("button", { name: "整改后第 1 张" }));
		expect(screen.getByTestId("target").textContent).toBe("1-0-single");
	});

	it("两组都有照片时可以切到前后对比", async () => {
		const user = userEvent.setup();
		render(<Harness initial={{ group: 1, index: 0 }} />);
		await user.click(screen.getByRole("tab", { name: "前后对比" }));
		expect(screen.getByTestId("target").textContent).toBe("1-0-compare");
		expect(screen.getByRole("slider", { name: "拖动对比整改前与整改后" })).toBeTruthy();
	});

	it("支持 violet 工具栏缩放、旋转、翻转、重置、列表显隐与点击空白关闭", async () => {
		const user = userEvent.setup();
		render(<Harness initial={{ group: 0, index: 0 }} />);
		const dialog = screen.getByRole("dialog", { name: "查看照片：配电箱未上锁" });

		// 放大、左/右旋转、水平/垂直翻转与重置
		await user.click(screen.getByRole("button", { name: "放大" }));
		expect(screen.getByText("150%")).toBeTruthy();

		const img = screen.getByAltText("整改前第 1 张");
		await user.click(screen.getByRole("button", { name: "左旋转" }));
		await user.click(screen.getByRole("button", { name: "水平翻转" }));
		expect(img.style.transform).toContain("scale(-1.5, 1.5)");
		expect(img.style.transform).toContain("rotate(-90deg)");

		// 双击图片重置变换
		fireEvent.doubleClick(img);
		expect(screen.getByText("100%")).toBeTruthy();
		expect(img.style.transform).toContain("scale(1, 1)");
		expect(img.style.transform).toContain("rotate(0deg)");

		// 键盘 +/- 缩放
		fireEvent.keyDown(window, { key: "+" });
		expect(screen.getByText("150%")).toBeTruthy();
		fireEvent.keyDown(window, { key: "-" });
		expect(screen.getByText("100%")).toBeTruthy();

		// 顶部列表按钮可收起与展开底部缩略条
		await user.click(screen.getByRole("button", { name: "收起图片列表" }));
		expect(screen.queryByRole("button", { name: "整改前第 1 张" })).toBeNull();
		await user.click(screen.getByRole("button", { name: "显示图片列表" }));
		expect(screen.getByRole("button", { name: "整改前第 1 张" })).toBeTruthy();

		// 点击图片本体不关闭，点击空白背景关闭
		await user.click(img);
		expect(screen.getByTestId("target").textContent).toBe("0-0-single");
		fireEvent.click(dialog);
		expect(screen.getByTestId("target").textContent).toBe("closed");
	});
});

describe("ProgressiveImage", () => {
	it("原图到达前显示模糊缩略图与加载提示，换图时用新的原图元素", () => {
		const { rerender } = render(
			<ProgressiveImage src="/f/1" thumbSrc="/t/1" alt="整改后" status />,
		);
		const full = screen.getByAltText("整改后");
		expect(full.className).toContain("opacity-0");
		expect(screen.getByRole("status").textContent).toContain("原图加载中");

		fireEvent.load(full);
		expect(screen.getByAltText("整改后").className).toContain("opacity-100");
		expect(screen.queryByRole("status")).toBeNull();

		rerender(<ProgressiveImage src="/f/2" thumbSrc="/t/2" alt="整改后" status />);
		const next = screen.getByAltText("整改后");
		expect(next).not.toBe(full);
		expect(next.className).toContain("opacity-0");
	});
});
