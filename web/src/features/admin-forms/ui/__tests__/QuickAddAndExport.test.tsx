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

describe("管理后台快速录问题与异步打包导出", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("支持内联新建责任人并点击「保存并继续添加」连续录入问题", async () => {
		const postedPayloads: unknown[] = [];
		const onClose = vi.fn();

		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input.toString();
			if (url === "/api/v1/admin/forms/f-1/issues" && init?.method === "POST") {
				postedPayloads.push(JSON.parse(String(init.body ?? "{}")));
				return jsonResponse(
					{
						id: "iss-new",
						form_id: "f-1",
						assignee_id: "a-new",
						assignee_name: "王五",
						assignee_label: "仓储组",
						description: "货架倾斜",
						status: "pending",
						sort_order: 1,
						original_photos: [],
						rectification: null,
						created_at: "2026-12-05T00:00:00Z",
						updated_at: "2026-12-05T00:00:00Z",
					},
					201,
				);
			}
			return jsonResponse({ items: [] });
		});

		renderWithQuery(<QuickAddIssueDialog open onClose={onClose} formId="f-1" assignees={[]} />);

		fireEvent.change(screen.getByPlaceholderText("输入姓名（如：张伟）"), {
			target: { value: "王五" },
		});
		fireEvent.change(screen.getByPlaceholderText("区分标签（可选，如：一车间）"), {
			target: { value: "仓储组" },
		});
		fireEvent.change(screen.getByLabelText(/问题描述/), {
			target: { value: "货架倾斜" },
		});

		fireEvent.click(screen.getByRole("button", { name: /保存并继续添加/ }));

		await waitFor(() => {
			expect(postedPayloads).toHaveLength(1);
		});
		expect(postedPayloads[0]).toEqual({
			assignee_id: null,
			new_assignee_name: "王五",
			new_assignee_label: "仓储组",
			description: "货架倾斜",
			photo_ids: [],
		});
		// 保持弹窗打开并清空问题描述以便录下一条
		expect(onClose).not.toHaveBeenCalled();
		expect((screen.getByLabelText(/问题描述/) as HTMLTextAreaElement).value).toBe("");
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
