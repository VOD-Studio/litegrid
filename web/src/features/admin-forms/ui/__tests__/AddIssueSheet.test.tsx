import type { AssigneeDTO } from "@entities/form/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddIssueSheet } from "../AddIssueSheet";

function renderWithQuery(ui: React.ReactElement) {
	const qc = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const assignees: AssigneeDTO[] = [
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

function mockBatch() {
	const posted: unknown[] = [];
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = typeof input === "string" ? input : input.toString();
		if (url === "/api/v1/admin/forms/f-1/issues/batch" && init?.method === "POST") {
			posted.push(JSON.parse(String(init.body ?? "{}")));
			return new Response(
				JSON.stringify({ created_count: 3, assignee_count: 2, issue_count: 2 }),
				{ status: 201, headers: { "Content-Type": "application/json" } },
			);
		}
		return new Response(JSON.stringify({ items: [] }), {
			headers: { "Content-Type": "application/json" },
		});
	});
	return posted;
}

describe("添加问题抽屉", () => {
	afterEach(() => vi.restoreAllMocks());

	it("回车逐条添加，默认发给所有责任人，并按条数 × 人数提示生成份数", async () => {
		const posted = mockBatch();
		const onClose = vi.fn();
		renderWithQuery(
			<AddIssueSheet open onClose={onClose} formId="f-1" assignees={assignees} />,
		);

		const input = screen.getByLabelText("新问题");
		fireEvent.change(input, { target: { value: "配电箱门未上锁" } });
		fireEvent.keyDown(input, { key: "Enter" });
		fireEvent.change(input, { target: { value: "消防通道堆放杂物" } });
		fireEvent.keyDown(input, { key: "Enter" });

		expect(screen.getAllByLabelText("问题标题")).toHaveLength(2);
		expect(screen.getByText(/共生成/).textContent).toContain("4");

		fireEvent.click(screen.getByRole("button", { name: /添加 2 个问题/ }));
		await waitFor(() => expect(posted).toHaveLength(1));
		expect(posted[0]).toEqual({
			target_scope: "per_item",
			new_assignee_name: "",
			new_assignee_label: "",
			issues: [
				{ title: "配电箱门未上锁", description: "", photo_ids: [], target_scope: "all" },
				{ title: "消防通道堆放杂物", description: "", photo_ids: [], target_scope: "all" },
			],
		});
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("粘贴多行自动拆成多条", () => {
		mockBatch();
		renderWithQuery(
			<AddIssueSheet open onClose={() => {}} formId="f-1" assignees={assignees} />,
		);
		fireEvent.paste(screen.getByLabelText("新问题"), {
			clipboardData: { getData: () => "问题一\n问题二\n\n问题三" },
		});
		const titles = screen.getAllByLabelText("问题标题") as HTMLInputElement[];
		expect(titles.map((t) => t.value)).toEqual(["问题一", "问题二", "问题三"]);
	});

	it("从某位责任人进入时默认只发给 TA，单条可改为先不指派", async () => {
		const posted = mockBatch();
		renderWithQuery(
			<AddIssueSheet
				open
				onClose={() => {}}
				formId="f-1"
				assignees={assignees}
				defaultAssigneeId="a-2"
			/>,
		);
		const input = screen.getByLabelText("新问题");
		fireEvent.change(input, { target: { value: "给李四的问题" } });
		fireEvent.keyDown(input, { key: "Enter" });
		fireEvent.change(input, { target: { value: "先放进待认领" } });
		fireEvent.keyDown(input, { key: "Enter" });

		const pickers = screen.getAllByRole("button", { name: "这条发给谁" });
		fireEvent.click(pickers[1]);
		fireEvent.click(await screen.findByRole("button", { name: /先不指派/ }));

		fireEvent.click(screen.getByRole("button", { name: /添加 2 个问题/ }));
		await waitFor(() => expect(posted).toHaveLength(1));
		expect((posted[0] as { issues: unknown[] }).issues).toEqual([
			{
				title: "给李四的问题",
				description: "",
				photo_ids: [],
				target_scope: "selected",
				assignee_ids: ["a-2"],
			},
			{ title: "先放进待认领", description: "", photo_ids: [], target_scope: "unassigned" },
		]);
	});
});
