---
title: Task planner
icon: ✅
labels: [tasks, projects, planning, calendar, workload, roles]
---

# Task planner

<!-- toc -->

The task planner organises work packages in **boards** with columns – similar to Microsoft Planner, deliberately lean: every task has an assignee, a goal (description and checklist), a due date, a priority and progress. On request there are also collaborators, team, locations, risk and effort. Boards belong to a space; whoever may edit there may also plan – unless the board is limited to **project roles** (see below).

## Creating a board

1. In the space, click **Tasks** on the left.
2. Choose **New board**, enter a name and short description.
3. The columns are preset with *To do*, *In progress*, *Review* and *Done* – via the gear icon they can be renamed, coloured, added (up to 12) and sorted.

> [!NOTE]
> The **status** of a task follows its column: the **first** one is *Open*, the **last** one *Done*, all in between are *In progress*. Whoever ticks off a task finds it in the last column afterwards. Only boards with a single column have a separate *Status* field in the task dialog.
> If a column is deleted, its cards move to the first column. When the columns change, finished tasks stay finished and move to the new last column. Open cards that end up in the last column this way are not completed automatically.

## Capturing tasks

- **Quickly**: **Create → New task** or <kbd>T</kbd>, or click **+** in the column – type a title, `Enter` (see *Capturing quickly*).
- **In detail**: click the card and fill in the dialog:

| Field | Purpose |
| --- | --- |
| **Assignee** | A person with access to the space – they are notified |
| **Collaborators** | Further people working on the task (up to 20, with access to the space). They are notified, find the task under *My tasks* and share its effort in the workload |
| **Team** | A group marked as team. New tasks take over the team of the board |
| **Effort (hours)** | Estimate for the whole task – the basis of the **workload** |
| **Risk** and **Risk description** | *Low*, *Medium* or *High*; shown as a badge on the card, the description on hover |
| **Locations** | One or more from the location list in the administration (up to 20) |
| **Start / Due** | Period; overdue tasks are marked red |
| **Priority** | Low, Normal, High, Urgent |
| **Column** | Where the card sits on the board – the status follows from it (see above) |
| **Progress** | A bar in percent. Either by hand on the slider or, with the switch **Progress from the checklist**, automatically from the share of completed items (4 items, 1 done = 25 %) |
| **Description** | Goal and background of the task – the *what* |
| **Chat** | Questions, status updates and agreements with @-mentions – the *who said what, when* (see below) |
| **Checklist** | Sub-steps to tick off (progress visible on the card) |
| **Tags** | e.g. `analysis`, `rollout` – as coloured badges on the card |
| **Page** | Links the task with a page, such as the project profile |
| **Dependencies** | Tasks this task waits for (see below) |
| **Repeat** | Daily, weekly, every 2 weeks, monthly, quarterly or yearly (see below) |

## Capturing quickly

A task should take seconds. That is what **quick capture** is for – available from anywhere:

- **Create → New task** at the top right, the <kbd>T</kbd> key, the command palette (<kbd>Ctrl</kbd> + <kbd>K</kbd>) or
  **New task** in *My tasks* (there the task is assigned to you automatically).
- **From a page**: select text and choose **As task** – in the selection bar when reading, as the last button of the bar
  in the editor. The title comes from the selection (its first line; the whole text becomes the description), and the
  page is linked if you wish. Assignee and due date are also available as fields there.
- **In a column** of a board (**+**): the same input line.

The first time, the board is the first one where you may add tasks; afterwards Knowstead remembers the one you used last
(from a page, it prefers a board in the page's space). `Enter` creates the task; a notice leads straight to it with
**Open**.

### Shorthand

Details can be typed along with the title. Knowstead shows below what it understood:

| Shorthand | Meaning |
| --- | --- |
| `@anna`, `@anna.schmidt`, `@me` | Assignee: the person whose username or name begins like this; `@me` is you |
| `today`, `tomorrow`, `friday` | Due; a weekday means the next one (on a Friday, the coming Friday) |
| `12.12.`, `12.12.2026`, `2026-12-12` | Due on this day; without a year the next such day |
| `!low`, `!high`, `!urgent` | Priority (`!normal` sets the default) |
| `4h`, `1,5h`, `30min` | Effort in hours |

Example: `Replace switch in the warehouse @tom tomorrow !high 4h` creates the task "Replace switch in the warehouse" for
Tom, due tomorrow, with high priority and four hours of effort. German words (`morgen`, `Freitag`, `!hoch`) work as well.

The recognition is deliberately careful:

- Every detail it recognises appears as a **chip** below the field; the **×** on it turns the word back into part of the
  title. So a "Monday" stays in the title if it was never meant as a date.
- "by", "on" and "until" in front of a date disappear with it ("Report by Friday" becomes "Report"); with "from
  Monday" everything stays text. Numbers such as `2.5` (a version number) or past dates are not dates.
- If the person is **unclear** – nobody found, or several fit ("Anna Becker", "Anna Schmidt") – **Create** stays disabled
  until you pick a person or undo the recognition. A task is never created for the wrong person.
- If the input consisted only of details ("tomorrow"), it counts as the title.

## Chat per task

To the right of the fields (below them on narrow screens) every task has a **chat** – for follow-up
questions, status updates and agreements that do not belong in the description. The column stays put
while you scroll through the fields; older messages scroll away inside it. It works like the comments
on a page:

- **@name** mentions a person; they receive a notification (and an email, if set up) that jumps
  straight into the task. After the **@** a list appears: first the people involved in the task (the
  assignee, whoever created it, everyone who has already written), then everyone else – keep typing to
  filter, **Enter** or a click selects, **Esc** closes only the list.
- People **without access** to the space are marked as such in the list. If you mention them anyway,
  Knowstead tells you after sending that they were not notified – they could not open the task.
- Anyone mentioned only when a message is **edited** is notified then; anyone already mentioned is not
  notified again. Clicking a mention opens that person's profile.
- Without a mention, the **assignee**, whoever **created** the task and everyone who has **already
  written** in the chat are informed about new messages.
- **Writing** requires at least the *Comment* role in the space – so people who cannot edit the task
  itself can still take part. Anyone who may only *read* reads along.
- Your own messages can be **edited** and **deleted** afterwards; space administrators may delete any
  message. Edits are marked as *edited*.
- New messages from others appear in the open dialog **without reloading**.

The card shows a counter (💬 3) with the number of messages; the CSV export has a *Messages* column.
The chat moves to the trash together with the task and comes back when it is restored; it disappears
with the task when it is deleted permanently.

**Spotting unread messages:** if others have written since you last looked into the chat, the counter
is highlighted in colour and carries a dot – on the card in the board and under *My tasks*. The tooltip
gives the number ("2 new messages in the chat"). As soon as you open the task the chat counts as read;
your own messages never count as unread.

> [!TIP]
> The **description** is the *what* – it is exported. The chat is the *who said what, when*. The
> search finds both; anything that should apply permanently still belongs in the description.

## Steering and coordinating

- **Drag and drop** moves cards between columns and changes the order. While dragging, the card is dimmed and tilts slightly, the target column lights up and a line shows where the card will land; when dropped it glides into place and the others slide up.
- **Ticking off on the card**: the circle left of the title completes the task – the tick draws itself, the title is struck through and the card glides into the last column. A second click reopens it (back to the first column). The column counters and the key figures above flash briefly. Only people who may change the state of this task see the circle.
- **Several cards at once**: click them while holding **Ctrl** or **Shift**. A bar appears that sets the assignee, column, due date and priority for all selected cards, marks them done or moves them to the trash (at most 100 at a time).
- **Live**: if someone else changes something in the same board, it appears without reloading.
- **Search**: the normal search also finds tasks – by title, description, labels and the **messages in the chat**. The hit opens the card in its board; if the term is in the chat, the hit shows the excerpt with the person's name under *In the chat* and jumps to exactly that message.
- **Trash**: deleted tasks stay in the space trash and can be restored together with their dependencies. Maintenance removes them after the configured retention time.
- **Export**: the **Download plan as CSV** icon creates a table with all columns (title, column, status, progress, assignee, dates, priority, labels, checklist, predecessors, description, number of messages, collaborators, team, locations, risk, effort) – for meetings and reports.
- **Filters** at the top: *All*, *Mine* (assignee or collaborator), *Open*, *Overdue*. As soon as tasks carry teams, locations or risks, selection fields for them are added.
- **Board, list, timeline or calendar**: the list shows all tasks with column, assignee, due date, priority and progress in a table – handy for meetings. The timeline and the calendar give an overview of the dates (see below).
- Above the plan are four **key figures**: *Open*, *Due this week*, *Overdue* and *Done this week*. The numbers count up when the plan opens and flash when they change. The line below shows the number of tasks, the **share completed** and the **overdue** tasks.

## Timeline

The **timeline** (icon next to board and list) shows every task with a start or due date as a bar – like a lean Gantt chart:

- **Dragging a bar** moves the whole period, **dragging the ends** changes start or due date (with edit permission in the space).
- The **scale** can be switched between days, weeks and months; a line marks today.
- Tasks are grouped by column and shown in its colour, overdue ones in red. Tasks with only a due date appear as a marker on the due day.
- The filters at the top (All, Mine, Open, Overdue) apply here too. Tasks without dates are listed below; clicking a task opens it.

## Calendar

The **calendar** (icon next to the timeline) shows tasks with their **dates** – as a **month** or a **week**:

- The arrows page through, **Today** jumps back; the new grid slides in from the direction you page.
- A task with **start and due date** appears as a **continuous bar** across its whole period; a period across the weekend continues in the next row. With only one of the two dates it appears on that day. The colour shows the state: red if overdue or urgent, yellow for high priority, grey and struck through when done. If a day has more than three bars, **+n more** opens that day's list.
- On the right is the **list of the selected day** – today at first, including everything that is **overdue**. It tells apart what is **due** that day and what is **ongoing** ("until 23 Oct", on the first day "Starts · until …"). The circle in front completes the task, a click on the title opens it.
- Tasks **without a start and without a due date** do not appear in the calendar; a note below gives their number. The plan's filters apply here too.
- On a phone the grid shows only a dot on days with dates; the list below names them.

**Across all spaces:** under **Calendar** (left navigation) the same view shows all tasks. **Mine** shows what is assigned to you, **All** everything you may see. The overdue tasks in today's list come from every month. **Subscribe to calendar** (top right) brings the due dates into your calendar app (see below).

## Projects

Under **Projects** (left navigation) you find **all plans** of all spaces you may see, as cards – an overview of what is running:

| On the card | Meaning |
| --- | --- |
| **Status** | The **project status** set on the board (*Planning*, *In progress*, *Paused*, *Completed*). If it is set to *Automatic*: *Planning* (no tasks or nothing started yet), *In progress* or *Completed* (all tasks done) |
| **Target date** | Yellow if open tasks are only due after it (*at risk*), red once it has passed |
| **Badges** | Priority and risk of the project, number of open high-risk tasks, team and locations |
| **Project leads** | People and teams with the project role *Project lead* |
| **Ring** | Share of completed tasks; the arc draws itself when the page opens |
| **Next date** | The earliest open task with a due date – with the distance in days, red if the date has passed |
| **People** | Whoever has the most tasks first; "+n" for more |
| **Bottom line** | Completed out of all tasks and the latest due date |

At the top are the key figures *Active*, *Completed*, *On track* (share of running projects without overdue tasks and without a target date at risk) and *Due this month*. The filters (*All*, *Active*, *Planning*, *Paused*, *Completed*), the selection by team and location and the search box narrow the cards; the search looks at plan name, space, description, team, locations and project leads. A click on the card opens the plan. **New plan** first asks for the space and opens the dialog there.

> [!NOTE]
> A "project" here is a plan in the task area of a space – the same plans you create there. Plans in spaces you may not see do not appear.

## Project details

Via the **gear icon** of a board (*Edit plan*), the tab **Project** holds what applies to the whole undertaking:

- **Project leads** – people or teams with the role *Project lead*. When you create a board, you are suggested yourself.
- **Project status** – *Automatic* (derived from the tasks) or by hand *Planning*, *In progress*, *Paused*, *Completed*. Paused and completed boards do not count towards the workload.
- **Priority**, **Target date**, **Team**, **Locations**, **Risk** with description.

The line below the toolbar of the board shows these details along with your own project role.

## Project roles

In the tab **Roles**, project leads and space administrators give roles to people or groups:

| Role | May |
| --- | --- |
| **Project lead** | everything in the board: tasks, project details, columns and roles |
| **Team member** | create, change, move tasks and move them to the trash |
| **Own tasks only** | on tasks where they are assignee or collaborator: column, progress and the checklist ticks; write in the chat |

**Who may make changes?** decides how the roles take effect:

- **As in the space** (default): whoever may edit in the space plans as usual. Project roles apply **in addition**.
- **Project roles only**: only people with a project role and the space administrators may make changes. Everyone else with read access watches (and writes in the chat if they may comment in the space).

**Read access to the space** is always required; archived spaces are read-only for everyone. A project role can also let someone take part who may only read in the space. Only space administrators may **delete** boards. Changes to roles are recorded in the audit log; whoever receives a role in person is notified.

## Workload

**Workload** (left navigation) shows per person and calendar week how many hours are planned – in relation to the weekly hours:

- What counts is the **remaining effort** of open tasks (effort × open share). It is spread evenly over **Monday to Friday** between today or the start date and the due date, and evenly over everyone involved. A task with only a start date occupies one working week from then.
- **Overdue** work counts towards the current week. The current week only has the capacity of its **remaining working days**; at weekends the view starts with the coming week.
- The darker the field, the fuller the week; **above 100 %** it is framed in red and carries a warning sign.
- Tasks **without an effort estimate** appear in their weeks as a number (dashed frame) but count as 0 hours. Percentages only appear once the task has an **Effort (hours)**.
- **“1 due”** below a figure names the tasks whose due date falls into that week.
- Tasks **without a date** are listed separately – they are missing from the weeks.
- **Hovering over a week** shows the tasks of that week: title, plan, due date and how many hours of it fall into this week – the ones due first at the top. A click on the week keeps the list open (also by keyboard with *Enter*, *Esc* closes it), a click on a task opens it.
- A click on the name of a row shows all open tasks behind it. The tab **Teams** sums up the members, including team tasks nobody is assigned to yet.

Without the permission **View workload**, everyone only sees themselves. With it, all people and teams appear; the **totals** also contain tasks from spaces you may not read (otherwise someone would look free who is not) – their titles appear nowhere, not even when hovering over a week; there they only show up as a number. Personal spaces only count if you may read them.

> [!NOTE]
> Knowstead does not know about public holidays, vacation or sick leave. Whoever works less for a longer period gets correspondingly fewer weekly hours.

> [!IMPORTANT]
> Evaluating the workload of individual people may require the consent of a works council or staff council (in Germany for example under § 87 (1) no. 6 of the Works Constitution Act). Grant the permission **View workload** only after this has been settled.

## Teams, locations and weekly hours

- **Teams** are groups with the box **Team** ticked (Administration → Groups). You maintain the members there; a directory synchronisation also applies to teams.
- **Locations** and **weekly hours** are maintained under **Administration → Planning** by whoever has the permission **Manage planning**. The default is 40 hours; a different value can be entered per person (part time), `0` means: not available for tasks.

## Motion

Ticks, cards and counters are deliberately lively: ticked cards glide into the last column, key figures count up, progress bars and rings grow from zero, cards and rows appear one after another. If that is too restless, switch off **Animations and 3D effects** in the user menu (or choose "Reduce motion" in the operating system) – everything is then in place immediately.

## Dependencies

As in Microsoft Planner Premium, tasks can **wait** for each other. In the task dialog under **Dependencies** you pick the task being waited for from the *Waiting for …* list – it appears right below. There you set the **dependency type**:

| Type | Meaning |
| --- | --- |
| **Finish → Start** | the task starts when the predecessor is finished (typical) |
| **Start → Start** | both start at the same time |
| **Finish → Finish** | both finish at the same time |
| **Start → Finish** | the task finishes when the predecessor starts |

The **lag** shifts by days (calendar days) – positive with a buffer, negative overlapping. A task can have up to 20 predecessors; Knowstead rejects cycles ("A waits for B, B waits for A").

**Across boards:** the predecessor may be in another board – even in another space, as long as you can see it. In the task dialog you first pick the board and then the task; the list shows the board behind the name. That way a sub-project depends on a milestone of the main plan. A waiting task is only moved if "move dependent tasks automatically" is on in **its own** board.

- **Dates are required for the arrows:** a task without a start and due date has no bar on the timeline and therefore no arrow – it is listed under *without date*, there with a small mark for its dependencies. The task dialog points this out. The dependency is still saved and shows as the **Waiting** badge.
- **Cards** with open predecessors carry the badge **Waiting** ("Waiting for: …"). A mark with a number also shows how many tasks are linked – on the predecessor as well. Hovering shows the names with the direction.
- The **timeline** draws arrows from the predecessor to the waiting task; the **Dependencies** icon shows and hides them. If a date does not fit the dependency, the arrow is marked red and the number of **scheduling conflicts** is shown at the top.
- **Move dependent tasks automatically** (switch when editing the board, on by default): if a task moves or becomes longer, the waiting tasks follow including their duration – across several levels. If you place a waiting task before its predecessor, it moves back behind it; a notice tells you so. Knowstead never moves anything forward. When turned off, conflicts are only marked; turning it on resolves existing conflicts.
- **Completed tasks** stay where they are. A completed predecessor no longer holds anyone up – even if its entered date is still in the future, you may bring the waiting task forward. If you reopen a completed task, Knowstead places it behind its open predecessors if necessary.

## Recurring tasks

For regular work – month-end closing, reviewing access rights, backup test – choose **Repeat** in the task dialog. A repeat icon appears on the card.

As soon as the task is **done**, Knowstead automatically creates the next one in the first column: same title, same assignee, start and due date shifted by the interval, checklist open again. If the task lies far in the past, the next date jumps into the future – missed dates are not made up.

Monthly and yearly series keep their day: a series on the 31st falls on the last day of shorter months and returns to the 31st afterwards. Moving the due date of the open task sets the new day.

> [!TIP]
> Without a due date, the next repetition counts from the day the task was completed.

## Reminders

Assignees are reminded **before the due date** and **once when overdue** – as a notification and, depending on the profile setting, by email. How early the reminder comes (on the due day, 1, 2 or 3 days or a week before, or not at all) is set by each person under **Profile & settings → Preferences**. The default is one day before.

## Subscribing to the calendar

Due dates can appear in your calendar application – Outlook, Apple Calendar, Google Calendar or Thunderbird:

1. Under **My tasks** or in the header of a board choose **Subscribe to calendar**.
2. **My tasks and reviews** (everything assigned to you and pages you are responsible for) or **Board "…"** (all open tasks of the board – handy as a team calendar).
3. **Generate link** and subscribe to the link in your calendar application:
   - **Outlook**: Calendar → *Add calendar* → *Subscribe from web* → paste link.
   - **Google Calendar**: *Other calendars* → **+** → *From URL* → paste link.
   - **Apple Calendar**: *File* → *New Calendar Subscription* → paste link – or directly **Open in calendar app**.

The calendar updates roughly every hour; tasks appear as all-day events with a link back to Knowstead.

> [!WARNING]
> The link works **without signing in** – do not share it. For security reasons it is only shown right after generating it. **Generate new link** invalidates the old one, **End subscription** blocks it immediately.

## My tasks

Under **My tasks** (left navigation, with counter) you see everything assigned to you or that you collaborate on (badge *Collaborating*) – across all spaces and grouped by urgency: *Overdue*, *Today*, *Next 7 days*, *Later*, *No due date*. The tab **Team** appears when one of your teams has open tasks nobody is assigned to yet. Clicking the circle ticks off the task: the tick draws itself, the title is struck through, the row glides out and the others move up. The same tasks appear in the **calendar** (left navigation) on their due date, and the plans at a glance under **Projects**.

## Showing tasks in pages

With the **Tasks** macro (slash menu `/tasks`, group *Macros*) tasks appear directly in a page, for example in the project profile. Via the gear icon you choose the board and what is shown:

- **Open** – all tasks of the board not yet done,
- **Only linked to this page**,
- **All** tasks of the board.

Whoever may edit in the board can tick off tasks right there and create new ones. Whoever may not see the board's space sees no tasks in the macro.

## Review tasks from the review schedule

If a board for the **review schedule** is set in the space settings, Knowstead automatically creates tasks for overdue page reviews ("Review page: …", tag `review-schedule`). Completing the task counts as reviewing the page – and vice versa. More in the chapter **Review schedule**.

> [!TIP]
> Proven structure for projects: a **project profile** page (goal, scope, participants) with the tasks macro, below it child pages for minutes and decisions – and a board in the same space.
