import type { AssigneeDTO } from "@entities/form/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExportPanel } from "../ExportPanel";
import { QuickAddIssueDialog } from "../QuickAddIssueDialog";

function renderWithQuery(ui: React.ReactElement) {
	const qc = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

function jsonResponse(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

const sampleAssignees: AssigneeDTO[] = [
	{
		id: "a-1",
		form_id: "f-1",
		name: "张伟",
		label: "一车间",
		display_name: "张伟（一车间）",
		sort_order: 1,
		created_at: "2026-12-05T00:00:00Z",
	},
	{
		id: "a-2",
		form_id: "f-1",
		name: "李四",
		label: "",
		display_name: "李四",
		sort_order: 2,
		created_at: "2026-12-05T00:00:00Z",
	},
];

describe("管理后台批量下发问题与异步打包导出", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("支持一次添加多条问题并统一向全部责任人下发", async () => {
		const postedPayloads: unknown[] = [];
		const onClose = vi.fn();

		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input.toString();
			if (url === "/api/v1/admin/forms/f-1/issues/batch" && init?.method === "POST") {
				postedPayloads.push(JSON.parse(String(init.body ?? "{}")));
				return jsonResponse({ created_count: 4, assignee_count: 2, issue_count: 2 }, 201);
			}
			return jsonResponse({ items: [] });
		});

		renderWithQuery(
			<QuickAddIssueDialog open onClose={onClose} formId="f-1" assignees={sampleAssignees} />,
		);

		// 默认即为「全部责任人（2 人）」，填第一条再追加第二条
		const firstTextarea = screen.getAllByPlaceholderText(/检查配电箱门/)[0];
		fireEvent.change(firstTextarea, { target: { value: "统一问题 1：配电箱上锁" } });

		fireEvent.click(screen.getByRole("button", { name: /再加一条问题/ }));
		const textareas = screen.getAllByPlaceholderText(/检查配电箱门/);
		expect(textareas).toHaveLength(2);
		fireEvent.change(textareas[1], { target: { value: "统一问题 2：通道畅通" } });

		fireEvent.click(screen.getByRole("button", { name: /统一保存下发/ }));

		await waitFor(() => {
			expect(postedPayloads).toHaveLength(1);
		});
		expect(postedPayloads[0]).toEqual({
			target_scope: "all",
			new_assignee_name: "",
			new_assignee_label: "",
			issues: [
				{ description: "统一问题 1：配电箱上锁", photo_ids: [] },
				{ description: "统一问题 2：通道畅通", photo_ids: [] },
			],
		});
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("支持按勾选责任人触发异步导出并展示下载链接", async () => {
		const exportPayloads: unknown[] = [];

		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input.toString();
			if (url === "/api/v1/admin/forms/f-1/exports" && init?.method === "POST") {
				exportPayloads.push(JSON.parse(String(init.body ?? "{}")));
				return jsonResponse(
					{
						id: "job-1",
						form_id: "f-1",
						requested_by: "admin-1",
						filter: { assignee_ids: ["a-1", "a-2"] },
						status: "queued",
						total_items: 0,
						processed_items: 0,
						archive_size_bytes: 0,
						downloadable: false,
						expires_at: null,
						created_at: "2026-12-05T00:00:00Z",
						completed_at: null,
					},
					202,
				);
			}
			if (url === "/api/v1/admin/forms/f-1/exports") {
				return jsonResponse({
					items: [
						{
							id: "job-done",
							form_id: "f-1",
							requested_by: "admin-1",
							filter: {},
							status: "completed",
							total_items: 4,
							processed_items: 4,
							archive_size_bytes: 204800,
							downloadable: true,
							download_url: "/api/v1/admin/forms/f-1/exports/job-done/download",
							expires_at: "2026-12-06T00:00:00Z",
							created_at: "2026-12-05T00:00:00Z",
							completed_at: "2026-12-05T00:00:02Z",
						},
					],
				});
			}
			return jsonResponse({});
		});

		renderWithQuery(<ExportPanel formId="f-1" selectedAssigneeIds={["a-1", "a-2"]} />);

		const downloadLink = await screen.findByRole("link", { name: /下载 ZIP/ });
		expect(downloadLink.getAttribute("href")).toBe(
			"/api/v1/admin/forms/f-1/exports/job-done/download",
		);

		fireEvent.click(screen.getByRole("button", { name: /导出已选 2 人/ }));
		await waitFor(() => {
			expect(exportPayloads).toHaveLength(1);
		});
		expect(exportPayloads[0]).toEqual({ assignee_ids: ["a-1", "a-2"] });
	});
});
