export type ListColor =
  "amber" | "green" | "blue" | "pink" | "lilac" | "orange";

export type Priority = "none" | "low" | "medium" | "high";

export type Option = { value: string; label: string };

export type Role = "owner" | "member" | "reader";

export type MenuSpace = {
  id: number;
  name: string;
  role: Role;
  personal: boolean;
  active: boolean;
};

export type Preferences = {
  theme: "system" | "light" | "dark";
  textSize: "87.5" | "100" | "112.5" | "125" | "140";
  colorVision: "default" | "protan-deutan" | "tritan";
  guidanceMode: "adaptive" | "guided" | "compact";
  completions: string[];
  menuCollapsed: boolean;
  shortcuts: string[];
};

export type SharedProps = {
  errors: Record<string, string>;
  today: string;
  user?: { name: string };
  spaces: MenuSpace[];
  preferences: Preferences;
};

export type SpaceInfo = { id: number; name: string };

export type HistoryItem = {
  id: string;
  who: string;
  what: string;
  when: string;
};

export type TaskRow = {
  id: number;
  title: string;
  done: boolean;
  listName: string;
  listColor: ListColor;
  statusName: string;
  priority: Priority;
  dueDate: string | null;
  dueTime: string | null;
  overdue: boolean;
  assignees: string;
};

export type TaskDetail = {
  id: number;
  title: string;
  done: boolean;
  listId: number;
  listName: string;
  listColor: ListColor;
  statusId: number;
  statusName: string;
  priority: Priority;
  dueDate: string | null;
  dueTime: string | null;
  startDate: string | null;
  notes: string;
  assigneeIds: string[];
  assignees: string;
  steps: { id: number; title: string; done: boolean }[];
  location?: string;
  durationMinutes?: number | null;
  tags?: string[];
};
