import { cn } from "@shared/lib/cn";

/** 常用驳回原因 */
export const REJECT_REASONS = ["照片看不清", "没拍到问题位置", "整改不彻底", "需要补充说明"];

/** 把勾选的原因与补充说明合成一条驳回原因。 */
export function composeRejectReason(reasons: string[], note: string): string {
	return [...reasons, note.trim()].filter(Boolean).join("；");
}

export interface RejectComposerProps {
	open: boolean;
	reasons: string[];
	onReasonsChange: (next: string[]) => void;
	note: string;
	onNoteChange: (next: string) => void;
	/** 责任人名字，用于提示「谁会看到」 */
	assigneeName?: string;
	/** 原因按钮底色（浅底面板上用白色） */
	chipTone?: "paper" | "white";
}

/** 驳回原因：常用原因多选 + 补充说明，收起时高度过渡为 0。 */
export function RejectComposer({
	open,
	reasons,
	onReasonsChange,
	note,
	onNoteChange,
	assigneeName,
	chipTone = "paper",
}: RejectComposerProps) {
	return (
		<div className="lg-collapse" data-open={open}>
			<div className="p-0.5">
				<div className="mb-2.5 font-medium">
					为什么驳回？
					<span className="text-[13px] font-normal text-muted">
						{" "}
						{assigneeName || "责任人"}会在手机上看到，问题回到 TA 的清单
					</span>
				</div>
				<div className="flex flex-wrap gap-1.5">
					{REJECT_REASONS.map((r) => {
						const on = reasons.includes(r);
						return (
							<button
								key={r}
								type="button"
								aria-pressed={on}
								tabIndex={open ? 0 : -1}
								onClick={() =>
									onReasonsChange(
										on ? reasons.filter((x) => x !== r) : [...reasons, r],
									)
								}
								className={cn(
									"h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors",
									on
										? "bg-st-rej text-white"
										: chipTone === "white"
											? "bg-white text-ink-2 hover:bg-mist"
											: "bg-paper-2 text-ink-2 hover:bg-mist",
								)}
							>
								{r}
							</button>
						);
					})}
				</div>
				<textarea
					value={note}
					onChange={(e) => onNoteChange(e.target.value)}
					rows={2}
					tabIndex={open ? 0 : -1}
					placeholder="补充说明（选填）"
					aria-label="驳回补充说明"
					className={cn(
						"mt-2.5 mb-3 block w-full resize-none rounded-[10px] px-3 py-2.5 leading-relaxed outline-none focus:bg-white focus:shadow-[inset_0_0_0_1.5px_var(--focus)]",
						chipTone === "white" ? "bg-white" : "bg-paper-2",
					)}
				/>
			</div>
		</div>
	);
}
