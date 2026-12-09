import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Tip } from "../Tip";

describe("Tip", () => {
	it("聚焦触发时把气泡渲染到浮层，不落在 overflow 容器内", async () => {
		const user = userEvent.setup();
		render(
			<div data-testid="clipped" className="overflow-hidden">
				<Tip label="直达链接说明">每个人都有专属直达链接</Tip>
			</div>,
		);

		await user.tab();
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "直达链接说明" }));

		const tooltip = await screen.findByRole("tooltip");
		expect(tooltip.textContent).toContain("每个人都有专属直达链接");
		expect(screen.getByTestId("clipped").contains(tooltip)).toBe(false);
	});
});
