import type { IssueDTO } from "@entities/form/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IssuePeek } from "../IssuePeek";

const base: IssueDTO = {
	id: "i-1",
	form_id: "f-1",
	assignee_id: "a-1",
	assignee_name: "张建国",
	assignee_label: "一车间",
	title: "配电箱未上锁",
	description: "",
	status: "rectified",
	sort_order: 1,
	original_photos: [],
	rectification: {
		note: "已上锁",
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
};

function mockApi() {
	const calls: Array<{ method: string; url: string; body: unknown }> = [];
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = typeof input === "string" ? input : input.toString();
		calls.push({
			method: init?.method ?? "GET",
			url,
			body: init?.body ? JSON.parse(String(init.body)) : null,
		});
		return new Response(JSON.stringify(base), {
			status: 200,
			headers: { "Content-Type": "application/json" },
		});
	});
	return calls;
}

function renderPeek(issue: IssueDTO, onNext = vi.fn()) {
	const qc = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	render(
		<QueryClientProvider client={qc}>
			<IssuePeek
				formId="f-1"
				issue={issue}
				position={1}
				total={3}
				onPrev={vi.fn()}
				onNext={onNext}
				onClose={vi.fn()}
				onEdit={vi.fn()}
				onDelete={vi.fn()}
				onDownload={vi.fn()}
			/>
		</QueryClientProvider>,
	);
	return onNext;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("复核面板", () => {
	it("待复核的提交可以直接通过，并切到下一条", async () => {
		const user = userEvent.setup();
		const calls = mockApi();
		const onNext = renderPeek(base);
		expect(screen.getByText("待复核")).toBeTruthy();
		await user.click(screen.getByRole("button", { name: /通过/ }));
		await waitFor(() => expect(onNext).toHaveBeenCalled());
		expect(
			calls.some(
				(c) => c.method === "POST" && c.url === "/api/v1/admin/forms/f-1/issues/i-1/review",
			),
		).toBe(true);
	});

	it("已确认的提交只显示下一条", () => {
		mockApi();
		renderPeek({
			...base,
			rectification: base.rectification && {
				...base.rectification,
				reviewed_at: "2026-12-09T02:00:00Z",
			},
		});
		expect(screen.queryByRole("button", { name: /通过/ })).toBeNull();
		// 顶栏图标按钮与底部主按钮都叫「下一条」
		expect(screen.getAllByRole("button", { name: "下一条" })).toHaveLength(2);
	});

	it("超期问题显示期限并可延期 3 天", async () => {
		const user = userEvent.setup();
		const calls = mockApi();
		const due = new Date(Date.now() + 2 * 86_400_000);
		renderPeek({ ...base, status: "pending", rectification: null, due_at: due.toISOString() });
		expect(screen.getByText("剩 2 天")).toBeTruthy();
		await user.click(screen.getByRole("button", { name: "延期 3 天" }));
		await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
		const put = calls.find((c) => c.method === "PUT");
		expect(put?.url).toBe("/api/v1/admin/forms/f-1/issues/i-1/due");
		const body = put?.body as { due_at: string } | undefined;
		const next = new Date(body?.due_at ?? "");
		expect(Math.round((next.getTime() - due.getTime()) / 86_400_000)).toBe(3);
	});
});
