import type { IssueDTO } from "@entities/form/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { Toaster } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewInbox } from "../ReviewInbox";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, className }: { children: ReactNode; className?: string }) => (
		<a href="#test" className={className}>
			{children}
		</a>
	),
}));

function issue(over: Partial<IssueDTO> & { id: string; title: string }): IssueDTO {
	return {
		form_id: "f-1",
		form_title: "二季度消防隐患整改",
		assignee_id: "a-1",
		assignee_name: "张建国",
		assignee_label: "一车间",
		description: "",
		status: "rectified",
		sort_order: 1,
		original_photos: [],
		rectification: {
			note: "已整改",
			rejected_reason: "",
			rejected_at: null,
			submitted_at: "2026-12-09T01:00:00Z",
			reviewed_at: null,
			updated_at: "2026-12-09T01:00:00Z",
			photos: [],
		},
		due_at: null,
		due_overridden: false,
		created_at: "2026-12-01T00:00:00Z",
		updated_at: "2026-12-09T01:00:00Z",
		...over,
	};
}

const queue: IssueDTO[] = [
	issue({ id: "i-1", title: "灭火器挂在管道上", due_at: "2026-12-07T01:00:00Z" }),
	issue({ id: "i-2", title: "配电箱外壳烧蚀", status: "partial" }),
	issue({ id: "i-3", title: "货架超高堆放", form_id: "f-2", form_title: "仓储区安全巡检" }),
];

function mockApi() {
	const calls: string[] = [];
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = typeof input === "string" ? input : input.toString();
		const method = init?.method ?? "GET";
		calls.push(`${method} ${url}`);
		const body = url.endsWith("/review-queue") ? { items: queue } : queue[0];
		return new Response(JSON.stringify(body), {
			status: 200,
			headers: { "Content-Type": "application/json" },
		});
	});
	return calls;
}

function renderInbox() {
	const qc = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return render(
		<QueryClientProvider client={qc}>
			<ReviewInbox />
			<Toaster />
		</QueryClientProvider>,
	);
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("待复核收件箱", () => {
	it("按表单分组，默认复核最早的一条，迟交的提交打上标记", async () => {
		mockApi();
		renderInbox();
		const list = await screen.findByRole("region", { name: "待复核列表" });
		expect(within(list).getByText("二季度消防隐患整改")).toBeTruthy();
		expect(within(list).getByText("仓储区安全巡检")).toBeTruthy();
		const panel = screen.getByRole("region", { name: "复核这一条" });
		expect(within(panel).getByRole("heading", { name: "灭火器挂在管道上" })).toBeTruthy();
		expect(within(panel).getByText(/迟交 2 天/)).toBeTruthy();
	});

	it("通过后切到下一条，撤销会把它放回队列", async () => {
		const user = userEvent.setup();
		const calls = mockApi();
		renderInbox();
		const panel = await screen.findByRole("region", { name: "复核这一条" });
		await user.click(within(panel).getByRole("button", { name: /通过/ }));

		await waitFor(() =>
			expect(calls).toContain("POST /api/v1/admin/forms/f-1/issues/i-1/review"),
		);
		expect(within(panel).getByRole("heading", { name: "配电箱外壳烧蚀" })).toBeTruthy();
		expect(within(panel).getByRole("button", { name: /确认进度/ })).toBeTruthy();

		await user.click(await screen.findByRole("button", { name: "撤销" }));
		await waitFor(() =>
			expect(calls).toContain("DELETE /api/v1/admin/forms/f-1/issues/i-1/review"),
		);
		expect(within(panel).getByRole("heading", { name: "灭火器挂在管道上" })).toBeTruthy();
	});

	it("J / K 切换，驳回必须先选原因", async () => {
		const user = userEvent.setup();
		const calls = mockApi();
		renderInbox();
		const panel = await screen.findByRole("region", { name: "复核这一条" });
		fireEvent.keyDown(window, { key: "j" });
		expect(within(panel).getByRole("heading", { name: "配电箱外壳烧蚀" })).toBeTruthy();
		fireEvent.keyDown(window, { key: "k" });
		expect(within(panel).getByRole("heading", { name: "灭火器挂在管道上" })).toBeTruthy();

		await user.click(within(panel).getByRole("button", { name: /^驳回/ }));
		const confirmBtn = within(panel).getByRole("button", {
			name: "确认驳回",
		}) as HTMLButtonElement;
		expect(confirmBtn.disabled).toBe(true);
		await user.click(within(panel).getByRole("button", { name: "照片看不清" }));
		await user.click(confirmBtn);
		await waitFor(() =>
			expect(calls).toContain("POST /api/v1/admin/forms/f-1/issues/i-1/reject"),
		);
	});
});
