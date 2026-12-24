import type { FormSummaryDTO } from "@entities/form/model/types";
import { useAdminMembersOverview } from "@features/projects/api/members-api";
import { cn } from "@shared/lib/cn";
import { ProgressRing } from "@shared/ui/ProgressRing";
import { ScrollArea } from "@shared/ui/ScrollArea";
import { useNavigate } from "@tanstack/react-router";
import {
	AlertTriangle,
	BarChart3,
	Inbox,
	LayoutGrid,
	Plus,
	Search,
	ShieldCheck,
	User,
	Users,
} from "lucide-react";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";

const PaletteContext = createContext<() => void>(() => {});

/** 在后台任意位置打开命令面板 */
export function useOpenCommandPalette() {
	return useContext(PaletteContext);
}

const STATUS_LABEL = { open: "收集中", draft: "草稿", closed: "已关闭" } as const;

interface PaletteItem {
	key: string;
	group: "操作" | "人员" | "表单";
	label: string;
	hint?: string;
	icon: ReactNode;
	run: () => void;
}

/**
 * ⌘K / Ctrl+K 命令面板：搜索人员、整改表单并跳转，或执行常用操作。
 * 方向键移动高亮、回车执行、Esc 关闭；高亮只改背景色，不改变行高。
 */
export function CommandPaletteProvider({
	forms,
	isSuperAdmin,
	children,
}: {
	forms: FormSummaryDTO[];
	isSuperAdmin: boolean;
	children: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const [q, setQ] = useState("");
	const [active, setActive] = useState(0);
	const navigate = useNavigate();
	const listRef = useRef<HTMLDivElement>(null);
	const { data: membersResp } = useAdminMembersOverview();
	const members = membersResp?.items ?? [];

	const show = useCallback(() => {
		setQ("");
		setActive(0);
		setOpen(true);
	}, []);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				setOpen((v) => !v);
				setQ("");
				setActive(0);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	const items = useMemo<PaletteItem[]>(() => {
		const go = (fn: () => void) => () => {
			setOpen(false);
			fn();
		};
		const actions: PaletteItem[] = [
			{
				key: "hub",
				group: "操作",
				label: "工作总览（全员看板与统计图表）",
				icon: <LayoutGrid className="size-4" />,
				run: go(() => void navigate({ to: "/admin" })),
			},
			{
				key: "risk",
				group: "操作",
				label: "待办与风险中心（任务预警与整改复核）",
				icon: <AlertTriangle className="size-4" />,
				run: go(() => void navigate({ to: "/admin/projects/risk" })),
			},
			{
				key: "reports",
				group: "操作",
				label: "报表与导出",
				icon: <BarChart3 className="size-4" />,
				run: go(() => void navigate({ to: "/admin/reports" })),
			},
			{
				key: "users",
				group: "操作",
				label: "用户管理（人员账号与批量导入）",
				icon: <Users className="size-4" />,
				run: go(() => void navigate({ to: "/admin/users" })),
			},
			{
				key: "new",
				group: "操作",
				label: "发布新整改表单",
				icon: <Plus className="size-4" />,
				run: go(() => void navigate({ to: "/admin/forms/new" })),
			},
			{
				key: "review",
				group: "操作",
				label: "复核新提交的整改",
				icon: <Inbox className="size-4" />,
				run: go(() => void navigate({ to: "/admin/review" })),
			},
		];
		if (isSuperAdmin) {
			actions.push({
				key: "accounts",
				group: "操作",
				label: "管理员与权限管理",
				icon: <ShieldCheck className="size-4" />,
				run: go(() => void navigate({ to: "/admin/accounts" })),
			});
		}
		const memberItems: PaletteItem[] = members
			.filter((m) => !m.disabled)
			.map((m) => ({
				key: `m-${m.id}`,
				group: "人员",
				label: m.department ? `${m.display_name}（${m.department}）` : m.display_name,
				hint: `${m.task_total} 任务 · ${m.average_progress}%`,
				icon: <User className="size-4 text-brand" />,
				run: go(
					() =>
						void navigate({
							to: "/admin/members/$userId",
							params: { userId: m.id },
						}),
				),
			}));
		const formItems: PaletteItem[] = forms
			.filter((f) => f.kind !== "project")
			.map((f) => ({
				key: f.id,
				group: "表单",
				label: f.title,
				hint: `${STATUS_LABEL[f.status]} · ${f.progress.rectified}/${f.progress.total}`,
				icon: (
					<ProgressRing
						value={f.progress.total ? f.progress.rectified / f.progress.total : 0}
						size={16}
						stroke={2.4}
						dashedTrack={f.status === "draft"}
					/>
				),
				run: go(() =>
					f.status === "draft"
						? void navigate({
								to: "/admin/forms/$formId/setup",
								params: { formId: f.id },
							})
						: void navigate({ to: "/admin/forms/$formId", params: { formId: f.id } }),
				),
			}));
		const kw = q.trim().toLowerCase();
		const match = (s: string) => !kw || s.toLowerCase().includes(kw);
		return [
			...actions.filter((a) => match(a.label)),
			...memberItems.filter((m) => match(m.label)).slice(0, 8),
			...formItems.filter((f) => match(f.label)).slice(0, 8),
		];
	}, [forms, isSuperAdmin, members, navigate, q]);

	useEffect(() => {
		listRef.current
			?.querySelector<HTMLElement>(`[data-index="${active}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [active]);

	const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.key === "ArrowDown") {
			e.preventDefault();
			setActive((i) => Math.min(items.length - 1, i + 1));
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			setActive((i) => Math.max(0, i - 1));
		} else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
			e.preventDefault();
			items[active]?.run();
		}
	};

	let lastGroup = "";

	return (
		<PaletteContext.Provider value={show}>
			{children}
			<ModalOverlay
				isOpen={open}
				onOpenChange={setOpen}
				isDismissable
				className="lg-overlay fixed inset-0 z-50 bg-[rgba(15,27,45,0.22)] backdrop-blur-[2px]"
			>
				<Modal
					data-side="palette"
					className="lg-palette fixed top-[12vh] left-1/2 w-[min(620px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-[18px] bg-white shadow-[var(--shadow-soft)] outline-none"
				>
					<Dialog aria-label="搜索或跳转" className="outline-none">
						<div className="relative">
							<Search className="pointer-events-none absolute top-[20px] left-5 size-[18px] text-muted" />
							<input
								autoFocus
								value={q}
								onChange={(e) => {
									setQ(e.target.value);
									setActive(0);
								}}
								onKeyDown={onInputKey}
								placeholder="搜索表单，或输入要做的事…"
								aria-label="搜索表单或操作"
								className="h-[58px] w-full bg-transparent pr-5 pl-[50px] text-base outline-none placeholder:text-[#8792a2]"
							/>
						</div>
						<div className="mx-4 h-px bg-mist" />
						<ScrollArea
							className="max-h-[380px]"
							viewportRef={listRef}
							viewportClassName="px-2 pt-1.5 pb-2.5"
							aria-label="搜索结果"
						>
							<div role="listbox" aria-label="结果">
								{items.length === 0 && (
									<div className="py-9 text-center text-muted">
										没有找到「{q}」
									</div>
								)}
								{items.map((it, i) => {
									const header = it.group !== lastGroup ? it.group : null;
									lastGroup = it.group;
									return (
										<div key={it.key}>
											{header && (
												<div className="px-3 pt-2.5 pb-1 text-xs text-muted">
													{header}
												</div>
											)}
											<button
												type="button"
												role="option"
												aria-selected={i === active}
												data-index={i}
												onMouseMove={() => setActive(i)}
												onClick={it.run}
												className={cn(
													"flex h-[42px] w-full items-center gap-3 rounded-[10px] px-3 text-left text-ink-2 transition-colors",
													i === active && "bg-paper-2 text-foreground",
												)}
											>
												<span
													className={cn(
														"flex size-[26px] shrink-0 items-center justify-center rounded-[7px] bg-paper-2 text-muted",
														i === active && "bg-white",
													)}
												>
													{it.icon}
												</span>
												<span className="min-w-0 flex-1 truncate">
													{it.label}
												</span>
												{it.hint && (
													<span className="text-[12.5px] text-muted">
														{it.hint}
													</span>
												)}
											</button>
										</div>
									);
								})}
							</div>
						</ScrollArea>
						<div className="flex gap-4 bg-paper px-4 py-2.5 text-xs text-muted">
							<span>↑↓ 选择</span>
							<span>↵ 打开</span>
							<span>Esc 关闭</span>
						</div>
					</Dialog>
				</Modal>
			</ModalOverlay>
		</PaletteContext.Provider>
	);
}
