import type { IssueDTO, IssueStatus } from "@entities/form/model/types";
import { parseAssigneePaste } from "@shared/lib/assignee-parser";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicRectifyExperience } from "../PublicRectifyExperience";

function renderWithQuery(ui: React.ReactElement) {
	const qc = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

function json(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

const progress = (rectified: number, total: number, rejected = 0) => ({
	total,
	rectified,
	partial: 0,
	pending: total - rectified - rejected,
	rejected,
	completion_rate: total ? Math.round((rectified / total) * 100) : 0,
	state: "in_progress",
});

const assignee = {
	id: "a-1",
	form_id: "form-1",
	name: "张建国",
	label: "一车间",
	display_name: "张建国（一车间）",
	sort_order: 1,
	created_at: "2026-12-05T00:00:00Z",
};

const photo = (id: string) => ({
	media_id: id,
	sort_order: 0,
	width: 800,
	height: 600,
	thumb_url: `/m/${id}?variant=thumb`,
	full_url: `/m/${id}?variant=full`,
});

function issue(over: Partial<IssueDTO> & { id: string; status: IssueStatus }): IssueDTO {
	return {
		form_id: "form-1",
		assignee_id: "a-1",
		assignee_name: "张建国",
		assignee_label: "一车间",
		title: "",
		description: "",
		sort_order: 1,
		original_photos: [],
		rectification: null,
		due_at: null,
		due_overridden: false,
		created_at: "2026-12-05T00:00:00Z",
		updated_at: "2026-12-05T00:00:00Z",
		...over,
	};
}

interface MockOptions {
	status?: "open" | "closed";
	requiresPasscode?: boolean;
	issues: IssueDTO[];
	pool?: IssueDTO[];
}

/** 公开端接口桩：记录提交 / 认领请求体，其余按状态返回 */
function mockPublicApi(opts: MockOptions) {
	let unlocked = !opts.requiresPasscode;
	const submitted: unknown[] = [];
	const claimed: unknown[] = [];
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = typeof input === "string" ? input : input.toString();
		const method = init?.method ?? "GET";
		const meta = () => ({
			id: "form-1",
			collection_mode: "assigned",
			title: "12 月消防安全隐患整改",
			description: "请针对问题上传整改后照片",
			status: opts.status ?? "open",
			require_rectification_note: false,
			max_items_per_assignee: 0,
			max_photos_per_field: 6,
			requires_passcode: Boolean(opts.requiresPasscode),
			unlocked,
		});
		if (url === "/api/v1/public/forms/tok-1" && method === "GET") return json(meta());
		if (url === "/api/v1/public/forms/tok-1/unlock" && method === "POST") {
			if (JSON.parse(String(init?.body)).passcode !== "8899") {
				return json({ error: "BAD_PASSCODE", message: "口令不正确" }, 403);
			}
			unlocked = true;
			return json(meta());
		}
		if (url === "/api/v1/public/forms/tok-1/assignees") {
			return json({
				items: [{ assignee, progress: progress(2, 3, 1), latest_submitted_at: null }],
				unassigned_count: opts.pool?.length ?? 0,
			});
		}
		if (url === "/api/v1/public/forms/tok-1/unassigned")
			return json({ items: opts.pool ?? [] });
		if (url === "/api/v1/public/forms/tok-1/assignees/a-1/issues") {
			return json({
				assignee,
				progress: progress(0, opts.issues.length),
				issues: opts.issues,
			});
		}
		if (
			url === "/api/v1/public/forms/tok-1/assignees/a-1/rectifications" &&
			method === "POST"
		) {
			submitted.push(JSON.parse(String(init?.body)));
			return json({ issues: [] });
		}
		if (url.startsWith("/api/v1/public/forms/tok-1/issues/") && url.endsWith("/claim")) {
			claimed.push(JSON.parse(String(init?.body)));
			return json(issue({ id: "pool-1", status: "pending" }));
		}
		return json({ error: "NOT_FOUND", message: "not found" }, 404);
	});
	return { submitted, claimed };
}

const rejectedIssue = issue({
	id: "iss-1",
	status: "rejected",
	title: "配电箱门锁故障",
	description: "配电箱门未锁闭",
	original_photos: [photo("m-orig")],
	rectification: {
		note: "旧说明",
		rejected_reason: "照片模糊请重拍正面",
		rejected_at: "2026-12-05T01:00:00Z",
		submitted_at: "2026-12-05T00:30:00Z",
		reviewed_at: null,
		updated_at: "2026-12-05T01:00:00Z",
		photos: [photo("m-rec-1")],
	},
});

describe("分享链接填报页", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		window.localStorage.clear();
	});

	it("口令解锁后选择自己并在本机记住，打开驳回项查看原因并单独提交", async () => {
		const { submitted } = mockPublicApi({ requiresPasscode: true, issues: [rejectedIssue] });
		renderWithQuery(<PublicRectifyExperience token="tok-1" />);

		const pass = await screen.findByLabelText("访问口令");
		fireEvent.change(pass, { target: { value: "8899" } });
		fireEvent.click(screen.getByRole("button", { name: "进入" }));

		await screen.findByText("你是哪一位？");
		expect(await screen.findByText("已整改 2/3")).toBeTruthy();
		expect(screen.getByText("驳回 1")).toBeTruthy();
		fireEvent.click(screen.getByText("张建国"));
		expect(window.localStorage.getItem("litegrid:assignee:tok-1")).toBe("a-1");

		await screen.findByText("1 项被驳回，先处理它");
		fireEvent.click(await screen.findByRole("button", { name: /配电箱门锁故障/ }));

		await screen.findByText("照片模糊请重拍正面");
		const camera = screen.getByLabelText("拍照上传输入") as HTMLInputElement;
		const album = screen.getByLabelText("相册选择输入") as HTMLInputElement;
		expect(camera.getAttribute("capture")).toBe("environment");
		expect(album.multiple).toBe(true);

		fireEvent.change(screen.getByLabelText("整改说明"), {
			target: { value: "已补拍清晰正面照" },
		});
		fireEvent.click(screen.getByRole("button", { name: "提交整改" }));

		await waitFor(() => expect(submitted).toHaveLength(1));
		expect(submitted[0]).toEqual({
			items: [
				{
					issue_id: "iss-1",
					status: "rectified",
					note: "已补拍清晰正面照",
					photo_ids: ["m-rec-1"],
				},
			],
		});
	});

	it("没有照片时不能提交完全整改，切到「还在进行中」后只写进度也能提交", async () => {
		window.localStorage.setItem("litegrid:assignee:tok-1", "a-1");
		const { submitted } = mockPublicApi({
			issues: [issue({ id: "iss-2", status: "pending", title: "更换应急灯" })],
		});
		renderWithQuery(<PublicRectifyExperience token="tok-1" />);

		fireEvent.click(await screen.findByRole("button", { name: /更换应急灯/ }));
		const blocked = (await screen.findByRole("button", {
			name: "先拍一张整改后的照片",
		})) as HTMLButtonElement;
		expect(blocked.disabled).toBe(true);

		fireEvent.click(screen.getByRole("tab", { name: "还在进行中" }));
		fireEvent.change(screen.getByLabelText("整改说明"), {
			target: { value: "已采购配件，明天安装" },
		});
		fireEvent.click(screen.getByRole("button", { name: "提交进度" }));

		await waitFor(() => expect(submitted).toHaveLength(1));
		expect(submitted[0]).toEqual({
			items: [
				{
					issue_id: "iss-2",
					status: "partial",
					note: "已采购配件，明天安装",
					photo_ids: [],
				},
			],
		});
	});

	it("清单里可以直接把待认领问题认领到自己名下", async () => {
		window.localStorage.setItem("litegrid:assignee:tok-1", "a-1");
		const { claimed } = mockPublicApi({
			issues: [],
			pool: [
				issue({
					id: "pool-1",
					status: "pending",
					assignee_id: null,
					title: "走廊杂物堆放",
				}),
			],
		});
		renderWithQuery(<PublicRectifyExperience token="tok-1" />);

		await screen.findByText("走廊杂物堆放");
		fireEvent.click(screen.getByRole("button", { name: "认领到我名下" }));
		await waitFor(() => expect(claimed).toHaveLength(1));
		expect(claimed[0]).toEqual({ assignee_id: "a-1" });
	});

	it("表单关闭后只能查看：隐藏上报与认领，抽屉内不出现提交按钮", async () => {
		mockPublicApi({
			status: "closed",
			issues: [issue({ id: "iss-3", status: "pending", title: "消防栓锈蚀" })],
			pool: [
				issue({
					id: "pool-1",
					status: "pending",
					assignee_id: null,
					title: "走廊杂物堆放",
				}),
			],
		});
		renderWithQuery(<PublicRectifyExperience token="tok-1" initialAssigneeId="a-1" />);

		await screen.findByText("表单已停止收集，只能查看");
		expect(screen.queryByRole("button", { name: /上报新问题/ })).toBeNull();
		expect(screen.queryByRole("button", { name: "认领到我名下" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: /消防栓锈蚀/ }));
		await screen.findByText("表单已停止收集，只能查看。");
		expect(screen.queryByRole("button", { name: /提交/ })).toBeNull();
	});

	it("parseAssigneePaste 兼容空格、逗号、括号并实时识别重复行", () => {
		const res = parseAssigneePaste("张建国 一车间\n赵敏,安环部\n周明（仓储组）\n张建国 一车间");
		expect(res.readyCount).toBe(3);
		expect(res.duplicateCount).toBe(1);
		expect(res.rows[0]).toMatchObject({ name: "张建国", label: "一车间", status: "ready" });
		expect(res.rows[3]).toMatchObject({ name: "张建国", label: "一车间", status: "duplicate" });
	});
});
