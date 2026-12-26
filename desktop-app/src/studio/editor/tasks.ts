import type { CheckOverview, PassSummary } from "@studio/api";
import type { PassName } from "./site";

/**
 * Everything to do by hand as one list, in the order to do it: the validation
 * sites, questions about train sites, the new test sites. Kept free of the DOM
 * so the order can be tested.
 */
export interface TaskSite extends PassSummary {
  site: string;
}

export interface Task {
  key: string;
  group: "val" | "train" | "set";
  /** Text key of the task (check.task.*). */
  name: PassName | "first" | "questions" | "train" | "review" | "faulty";
  /** The pass over whole sites, when the task is one. */
  pass?: PassName;
  /** The set of sites; none: the validation sites. */
  set?: string;
  title?: string;
  sites: TaskSite[];
  open: number;
  total: number;
  /** An earlier task has to be finished first. */
  waits: boolean;
  error?: string;
  /** So many sites are enough, when that is fewer than all. */
  least?: number;
  /** Estimated time left. */
  seconds: number;
}

/**
 * Seconds per piece, as estimates: a control section holds about 17 vehicles
 * at 1.5 s a click and 8 s to look around, a search view is mostly looking.
 */
export const SECONDS = { blind: 34, repeat: 34, search: 12, question: 3 };

const passTask = (
  task: Pick<Task, "key" | "group" | "set" | "title" | "waits"> & {
    pass: PassName;
  },
  sites: TaskSite[],
): Task => {
  const total = sites.reduce((a, s) => a + s.of, 0);
  // A pass is open until it is confirmed, even with every section seen.
  const open = sites.reduce(
    (a, s) => a + (s.done ? 0 : Math.max(1, s.of - s.sections)),
    0,
  );
  return {
    ...task,
    name: task.group === "set" && task.pass === "blind" ? "first" : task.pass,
    sites,
    open,
    total,
    seconds: open * SECONDS[task.pass],
  };
};

export function taskList(o: CheckOverview): Task[] {
  const out: Task[] = [];
  if (o.ready) {
    for (const pass of ["blind", "search"] as const) {
      const sites = o.sites
        .filter((s) => s.needs.includes(pass) || s[pass].done)
        // Not needed any more (all sites are clicked blind): shown as it was.
        .map((s) => ({ site: s.site, ...s[pass] }));
      if (sites.length)
        out.push(
          passTask(
            {
              key: `val:${pass}`,
              group: "val",
              pass,
              waits: pass === "search" && out.some((t) => t.open),
            },
            sites,
          ),
        );
    }
    out.push({
      key: "val:questions",
      group: "val",
      name: "questions",
      sites: [],
      ...o.questions,
      // Its questions are complete only when every site was looked at.
      waits: o.questions.open === 0 && out.some((t) => t.open > 0),
      seconds: o.questions.open * SECONDS.question,
    });
  }
  const { open, answered } = o.train;
  if (open || answered)
    out.push({
      key: "train",
      group: "train",
      name: "train",
      sites: [],
      open: open || answered,
      total: open || answered,
      waits: false,
      seconds: open * SECONDS.question || 5,
    });
  for (const s of o.sets) {
    if (s.error !== undefined) {
      out.push({
        key: `${s.name}:faulty`,
        group: "set",
        name: "faulty",
        set: s.name,
        title: s.title,
        error: s.error,
        sites: [],
        open: 0,
        total: 0,
        waits: true,
        seconds: 0,
      });
      continue;
    }
    const { name: set, title } = s;
    // Scored, perhaps with part of the sites: open clicks are not wanted any more.
    const clicks = (task: Task, closed: boolean): Task =>
      closed ? { ...task, open: 0, waits: false, seconds: 0 } : task;
    const first = clicks(
      passTask(
        {
          key: `${set}:blind`,
          group: "set",
          set,
          title,
          pass: "blind",
          waits: false,
        },
        s.blind,
      ),
      s.blindClosed,
    );
    if (s.minSites < s.blind.length) first.least = s.minSites;
    out.push(first);
    if (s.repeat.length)
      out.push(
        clicks(
          passTask(
            {
              key: `${set}:repeat`,
              group: "set",
              set,
              title,
              pass: "repeat",
              waits: !s.enough,
            },
            s.repeat,
          ),
          s.closed,
        ),
      );
    if (s.review.total)
      out.push({
        key: `${set}:review`,
        group: "set",
        name: "review",
        set,
        title,
        sites: [],
        ...s.review,
        waits: false,
        seconds: s.review.open * SECONDS.question,
      });
  }
  return out;
}

/** Nothing left in it: also a finished pass that an earlier task keeps closed. */
export const isDone = (t: Task): boolean =>
  !t.open && (!t.waits || t.sites.length > 0);

/** The first task with something to do. */
export const currentTask = (tasks: Task[]): Task | null =>
  tasks.find((t) => t.open > 0 && !t.waits) ?? null;

export const openSite = (task: Task): string | null =>
  task.sites.find((s) => !s.done)?.site ?? null;

/** The open site after this one, to load its images ahead. */
export function followingSite(task: Task, site: string): string | null {
  const i = task.sites.findIndex((s) => s.site === site);
  return task.sites.slice(i + 1).find((s) => !s.done)?.site ?? null;
}

/** Whole minutes left, at least one while something is open. */
export const minutes = (tasks: Task[]): number =>
  Math.ceil(tasks.reduce((a, t) => a + t.seconds, 0) / 60);
