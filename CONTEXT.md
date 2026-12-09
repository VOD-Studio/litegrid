# litegrid

A mobile-first rectification form platform where administrators configure issue lists with photos, distribute shareable links, track per-person rectification progress, and export packaged results.

## Language

**Form（表单）**:
A top-level collection unit configured by an Admin that owns a Share Link, lifecycle state (`draft`, `open`, `closed`), and export scope. In v1, every Form represents a rectification collection.
_Avoid_: Survey, questionnaire, campaign, task

**Admin（管理员）**:
An authenticated operator of the shared back-office workspace who configures Forms, manages Assignees and Issues, reviews or rejects Rectifications, and downloads Export Packages.
_Avoid_: User, manager, owner, staff

**Share Link（分享链接）**:
A high-entropy, rotatable public URL belonging to a Form—optionally protected by a form-level passcode—that lets Assignees open and submit rectifications without logging in, and supports direct deep-linking to a specific Assignee.
_Avoid_: Public URL, invite link, short link

**Assignee（责任人）**:
A person listed on a specific Form's roster, uniquely identified within that Form by name plus an optional disambiguating label (such as department or badge number).
_Avoid_: User, employee, member, respondent

**Issue（问题项）**:
A concrete problem created by an Admin under a Form—carrying a description and original photos—assigned to an Assignee, with status `pending`, `rectified`, or `rejected`.
_Avoid_: Question, defect, ticket, item

**Rectification（整改反馈）**:
The current submitted evidence (rectification photos and optional notes) for a specific Issue; submitting transitions the Issue to `rectified`, while an Admin rejection transitions it to `rejected` with an optional reason.
_Avoid_: Answer, reply, submission

**Review（复核）**:
An Admin's confirmation of the current Rectification submission (`rectified` or `partial`), recorded on the Rectification without changing the Issue status. An Issue whose current submission is not yet confirmed is awaiting review（待复核）; resubmitting clears the confirmation, and rejecting removes it from the queue.
_Avoid_: Approval, audit, check

**Due Date（整改期限）**:
The deadline by which an Issue should be fully rectified: a Form's due days counted from when the Issue was created, unless an Admin set a specific date for that Issue (postponement). An Issue past its due date and not yet `rectified` is overdue（超期）.
_Avoid_: Deadline SLA, expiry, timeout

**Progress（整改进度）**:
The ratio of `rectified` Issues to total Issues for an Assignee or Form; `pending` and `rejected` Issues count as incomplete.
_Avoid_: Completion rate, score

**Export Package（导出包）**:
A ZIP archive generated for a Form (or selected Assignees/statuses) containing an Excel summary and detail workbook with embedded thumbnails alongside organized original and rectification photo folders.
_Avoid_: Download bundle, backup, report
